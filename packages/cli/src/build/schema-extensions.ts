/**
 * What a schema's `extensions` says, and a command's, read off source and never run
 * (SIG-1015, SIG-1033).
 *
 * `commands` is read by the build and baked into the bundle, so a path in it works
 * wherever the built app is. `extensions` was read by nothing: the build knew only
 * the app's own `sigil` manifest key. This is the reader, and it is a module of its
 * own with a small surface because two things ask it -- the warning about a
 * relative path below, and the build that bundles a literal sigil extension.
 *
 * ```ts
 * readSchemaExtensions(app): SchemaExtensions | undefined
 * readCommandExtensions(commands): SchemaExtensions[]
 * extensionsIn(parsed, { export }): SchemaExtensions | undefined
 * commandExtensionsIn(parsed): SchemaExtensions[]
 * settledKey(map, entry): string
 * isRelativeExtensionPath(path): boolean
 * checkRelativeExtensions(app, commands, settled, ownBin): Diagnostic[]
 * packageAdvice(map): string
 * ```
 *
 * ## What is read, and what is certain
 *
 * The schema is the object literal of the export of the module that holds it
 * (`findSchema()` says which module, and which export of it the generated entry
 * takes), followed to a module-scope `const` -- and a `const` named
 * anywhere but its declaration and the export is **not** followed, because
 * `schema.extensions = { ... }` after the fact is a different answer and a
 * warning has to be certain. A wrapper call (`defineSchema({ ... })`) is not looked
 * through: it may return anything, `extensions` included.
 *
 * An entry is **literal** when what runs can be read: a string, or an object
 * literal whose `path` is a string. Everything else -- a call, a name, a spread
 * after it that may have replaced the key, a path that is a template with a
 * substitution -- is **computed**, and is reported as computed and never guessed
 * at. A spread of something that is not a literal, or a key computed by an
 * expression, makes the whole map `complete: false`: its entries are real and
 * there may be others.
 *
 * ## A command's own map (SIG-1033)
 *
 * `Command.extensions` is the same declaration on a command, and a command module
 * is where one is written: the default export's own `extensions`, and those of the
 * object literals in its `commands` -- the inline commands a module carries whole.
 * (A command written inline in the **schema's** `commands` is a placeholder, whose
 * `extensions` a built app does not carry at all and `discover.ts` says so; it is not
 * read here.) The module is read as the `desc` lift reads it, so a one-argument call over
 * an object literal -- `command({ ... })` -- is the literal, where the schema's is not.
 *
 * What differs is the directory a relative path is relative to: a command module is
 * loaded from its file, so the runtime resolves against the directory that file is in,
 * and `baseDir` on it is not read. That is each command map's `baseDir`, and it is always
 * known. `command` on a map is where it came from: the names from the module's own
 * declaration, `[]`, down through its inline commands.
 */

import { importedAs, sealedResolver, lacksResolver, heldCommand } from './bindings.ts';
import type { Diagnostic } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import { defaultObject, type DefaultObject } from './extract.ts';
import {
  bindingObject,
  fieldOf,
  flatten,
  isNoBaseDir,
  literalString,
  objectLiteral,
  propertyKey,
  spelledKey,
  unwrapShallow,
  type Lacks,
  type Member,
  type Property,
} from './literals.ts';
import { isProtoSetter, mentions } from './main-settings.ts';
import { locate, parseModule, type ParsedModule } from './parse-module.ts';
import { findSchema } from './schema-module.ts';
import { walkTree, type ResolvedCommand } from './tree.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { extensionPackageName } from '@ttylabs/sigil/extensions';
import { readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import type { Expression } from 'oxc-parser';

/** One entry of a schema's `extensions` map. */
export interface SchemaExtension {
  /** One-based column of the entry. */
  readonly column: number;
  /**
   * Whether what runs is written down: a string, or an object literal whose `path`
   * is a string. `false` for a call, a name, a template with a substitution, or an
   * entry a later spread may have replaced.
   */
  readonly literal: boolean;
  /** The mount's name, which is the key and always the key. */
  readonly key: string;
  /** One-based line of the entry. */
  readonly line: number;
  /** The entry's value as written, which is the node to find or replace it by. */
  readonly node: Expression;
  /**
   * The declaration, when `literal`: the string itself, or `{ path }` for an object
   * entry. The rest of an object entry (`desc`, `alias`, `hidden`) is not read here.
   */
  readonly value?: string | { readonly path: string };
}

/** What a schema's `extensions` says. */
export interface SchemaExtensions {
  /**
   * The directory a relative path in `extensions` resolves against, when the source
   * says what it is: `baseDir: import.meta.dirname`, which is the directory the
   * schema's module is in, or an absolute string. Absent when the schema sets none (a
   * relative path is then the working directory's, which a build cannot know), and when
   * what it sets is anything else or may have been replaced by a spread.
   *
   * For a command's map it is the directory its module is in, which is what the runtime
   * resolves a command loaded from a file against; for one reached through a `load` it is
   * what the schema's is, the module's own `baseDir`, since a loaded declaration has no file.
   */
  readonly baseDir?: string;
  /**
   * Where a **command's** map is: the names of the inline commands from the module's own
   * declaration down to the one that holds it, and `[]` for the module's own. Absent for
   * the schema's map.
   */
  readonly command?: readonly string[];
  /**
   * `false` when a spread of something that is not a literal, or a key computed by
   * an expression, may add entries that are not listed -- as `...installedExtensions(dir)`
   * does, which is the ordinary way to write one.
   */
  readonly complete: boolean;
  /** The entries that are written down, in the order the object lists its keys. */
  readonly entries: readonly SchemaExtension[];
  /** The module the schema, or the command, is written in. */
  readonly file: string;
  /**
   * Whether the module is reached through a `load` and not a `path`, which is a command's map
   * with no directory of its module's to resolve against. Absent for the schema's.
   */
  readonly loaded?: boolean;
  /**
   * `true` when the schema, or for a command's map the module's default export, is seen to set no
   * `baseDir`: none is written and nothing may carry one, or what is written is `undefined` or
   * another falsy literal. Absent when one is set, readable or not, and when a spread or a computed
   * key may set one.
   */
  readonly noBaseDir?: boolean;
}

/**
 * Whether a path is relative without a doubt.
 *
 * It starts with `./` or `../` (or the backslash spellings, which a Windows path
 * is written with), or is exactly `.` or `..`. A bare word such as
 * `extensions/shout.mjs` is **not** called relative here: an `extensions` string that is
 * a bare word is read as a package name by the rule SIG-999 gives it (and bundled as one,
 * SIG-1042), or refused, and a relative path is never a spelling it can be.
 *
 * @param path - The path as written.
 * @returns Whether it is.
 */
export function isRelativeExtensionPath(path: string): boolean {
  return path === '.' || path === '..' || /^\.\.?[\\/]/.test(path);
}

/**
 * Reads the `extensions` of the schema an app's build reads.
 *
 * @param app - The app.
 * @returns What it says, or `undefined` when the schema cannot be read or has no
 *   `extensions` at all.
 */
export function readSchemaExtensions(app: DiscoveredApp): SchemaExtensions | undefined {
  try {
    // the export the walk followed, so that it is the one read wherever the walk went
    const { ambiguous, export: name, file } = findSchema(app.entry);
    // two exports of one file are handed to `main()`, and which is the schema is not said
    if (ambiguous) {
      return undefined;
    }
    return extensionsIn(parseModule(file, readFileSync(file, 'utf-8')), {
      ...(name !== undefined && { export: name }),
    });
  } catch {
    // a module that does not read or parse has been reported by what read it first
    return undefined;
  }
}

/**
 * Reads the `extensions` of the schema a module exports.
 *
 * @param parsed - The module.
 * @param options - `export`: the export that is the schema, which `findSchema()` answers --
 *   `default`, `schema`, or the name a `main()` call imported it as. Absent, the module is
 *   read as the generated entry reads one: its default export, and its `schema` export where
 *   there is none (`default ?? schema`). `windows`: apply the Windows rule to a literal
 *   `baseDir` rather than this platform's, which is how a test asks both answers from
 *   any machine (SIG-1043).
 * @returns What it says. `undefined` when there is no schema literal, or it does not
 *   spell `extensions`; `{ complete: false, entries: [] }` when it does and the value
 *   is not a literal map (`installedExtensions(dir)` on its own, say).
 */
export function extensionsIn(
  parsed: ParsedModule,
  options: { readonly export?: string; readonly windows?: boolean } = {}
): SchemaExtensions | undefined {
  const found = exportedObject(parsed, options.export);
  if (!found) {
    return undefined;
  }

  // the schema is known only if nothing else is done to it: `schema.extensions = ...`
  // names the binding a third time, and so does anything else that could write
  if (found.binding !== undefined && mentions(parsed, found.binding) > 2) {
    return undefined;
  }

  const lacks = lacksResolver(parsed);
  const baseDir = baseDirIn(parsed, found.object, lacks, options.windows);
  const noBaseDir = setsNoBaseDir(parsed, found.object, lacks);
  return mapIn(parsed, flatten(found.object, sealedResolver(parsed)), lacks, {
    baseDir,
    noBaseDir,
  });
}

/**
 * Reads the `extensions` of the command a module default-exports, and of the inline
 * commands that command declares (SIG-1033).
 *
 * @param parsed - The command module.
 * @param options - `loaded`: the module is the one a `load` imports, so a relative path is
 *   resolved against the `baseDir` it sets and not the directory it is in. `windows`: as
 *   for `extensionsIn()`.
 * @returns One map for each declaration that spells `extensions`, the module's own first
 *   and then the inline commands in the order their module lists them. Empty for a module
 *   whose default export is not a literal, or something else is done to it.
 */
export function commandExtensionsIn(
  parsed: ParsedModule,
  options: { readonly loaded?: boolean; readonly windows?: boolean } = {}
): SchemaExtensions[] {
  // `calls`: a one-argument call over an object literal is `command({ ... })`, which is how a
  // command module is ordinarily written, and what the `desc` lift reads it as
  const found = defaultObject(parsed, [], { calls: true });
  if (!found || (found.binding !== undefined && mentions(parsed, found.binding) > 2)) {
    return [];
  }

  const lacks = lacksResolver(parsed);
  // a command loaded from a file resolves against the directory the file is in. One a `load`
  // imported has no file to be beside, and is the working directory's unless it says `baseDir`
  const loaded = options.loaded === true;
  const baseDir = loaded
    ? baseDirIn(parsed, found.object, lacks, options.windows)
    : dirname(parsed.file);
  // an inline command under it is given the module's directory or `baseDir`, never its own
  const noBaseDir = setsNoBaseDir(parsed, found.object, lacks);
  return inlineMaps(parsed, found.object, [], lacks, { baseDir, loaded, noBaseDir });
}

/**
 * The maps a command literal declares, and those of the inline commands under it.
 *
 * @param parsed - The module.
 * @param command - The command's object literal.
 * @param at - The names from the module's own declaration down to this command.
 * @param lacks - Whether a name visibly holds no key.
 * @param base - The directory the module's paths resolve against, and whether it was loaded.
 * @returns Its own map, if it spells one, and then the ones under it.
 */
function inlineMaps(
  parsed: ParsedModule,
  command: Parameters<typeof flatten>[0],
  at: readonly string[],
  lacks: Lacks,
  base: {
    readonly baseDir: string | undefined;
    readonly loaded: boolean;
    readonly noBaseDir: boolean;
  }
): SchemaExtensions[] {
  const resolver = sealedResolver(parsed);
  const members = flatten(command, resolver);
  const maps: SchemaExtensions[] = [];

  const own = mapIn(parsed, members, lacks, { at, ...base });
  if (own) {
    maps.push(own);
  }

  // only an object literal of commands is read, and one a later spread may have replaced is not
  const field = fieldOf(members, 'commands', lacks);
  const inline = field.kind === 'written' ? unwrapShallow(field.node) : undefined;
  if (inline?.type !== 'ObjectExpression') {
    return maps;
  }

  const inner = flatten(inline, resolver).map(numbered);
  const seen = new Set<string>();
  for (const member of inner) {
    const key =
      member.type === 'SpreadElement' || isProtoSetter(member) ? undefined : propertyKey(member);
    if (key === undefined || seen.has(key)) {
      continue;
    }
    seen.add(key);

    const declared = fieldOf(inner, key, lacks);
    const literal =
      declared.kind === 'written'
        ? objectLiteral(heldCommand(parsed, declared.node).value)
        : undefined;
    if (literal) {
      maps.push(...inlineMaps(parsed, literal, [...at, key], lacks, base));
    }
  }

  return maps;
}

/**
 * What a literal's members say about its `extensions`.
 *
 * @param parsed - The module.
 * @param members - The literal's members, as `flatten()` lists them.
 * @param lacks - Whether a name visibly holds no key.
 * @param options - `baseDir`, and `at` for a command's map.
 * @returns The map; `undefined` when the literal does not spell `extensions`.
 */
function mapIn(
  parsed: ParsedModule,
  members: readonly Member[],
  lacks: Lacks,
  options: {
    readonly at?: readonly string[];
    readonly baseDir?: string;
    readonly loaded?: boolean;
    readonly noBaseDir?: boolean;
  }
): SchemaExtensions | undefined {
  const field = fieldOf(members, 'extensions', lacks);
  const { at, baseDir, loaded, noBaseDir } = options;
  const file = parsed.file;

  if (field.kind === 'absent') {
    return undefined;
  }

  const map = field.kind === 'written' ? unwrapShallow(field.node) : undefined;
  if (map?.type !== 'ObjectExpression') {
    return {
      ...(at !== undefined && { command: at }),
      complete: false,
      entries: [],
      file,
      ...(loaded && { loaded }),
    };
  }

  // a numeric key is the string it is spelled as (`1.0` and `0x1` are `'1'`), so `{ '1': a, 1: b }`
  // is one key and the last spelling wins, as it does for the object
  const entriesOf = flatten(map, sealedResolver(parsed)).map(numbered);
  const entries: SchemaExtension[] = [];
  let complete = true;

  for (const member of entriesOf) {
    // `__proto__: value` sets the prototype and is not a key
    if (isProtoSetter(member as Property)) {
      complete = false;
      continue;
    }

    const key = member.type === 'SpreadElement' ? undefined : propertyKey(member);

    // a spread that was not a literal, or a key that is an expression
    if (key === undefined) {
      complete = false;
      continue;
    }

    // keys are listed once, where the object first has them
    if (entries.some((entry) => entry.key === key)) {
      continue;
    }

    entries.push(entryOf(parsed, entriesOf, key, lacks));
  }

  return {
    ...(baseDir !== undefined && { baseDir }),
    ...(at !== undefined && { command: at }),
    complete,
    entries,
    file,
    ...(loaded && { loaded }),
    ...(noBaseDir && { noBaseDir }),
  };
}

/**
 * The key an entry is kept under in the set of the ones the build has settled.
 *
 * A key alone is not enough once a command can declare a map too: two maps may both have a
 * `shout`. The position is not enough either, since an entry read through a spread of a
 * `const` is placed at the spread.
 *
 * @param map - The map the entry is in.
 * @param entry - The entry.
 * @returns A string naming this entry of this map.
 */
export function settledKey(map: SchemaExtensions, entry: SchemaExtension): string {
  return JSON.stringify([map.file, map.command ?? null, entry.line, entry.column, entry.key]);
}

/**
 * Reads the `extensions` of the commands a tree names the modules of.
 *
 * @param commands - The resolved tree's commands.
 * @returns The maps of each module once, in the order the tree first names them.
 */
export function readCommandExtensions(commands: readonly ResolvedCommand[]): SchemaExtensions[] {
  // a module some command is found at by a `path` or a walk is read as a file in a directory;
  // one only ever a `load` imports is not
  const modules = new Map<string, boolean>();
  for (const { command } of walkTree(commands)) {
    if (command.module !== undefined) {
      modules.set(command.module, (modules.get(command.module) ?? true) && command.loaded === true);
    }
  }

  return [...modules].flatMap(([file, loaded]) => {
    try {
      return commandExtensionsIn(parseModule(file, readFileSync(file, 'utf-8')), { loaded });
    } catch {
      // a module that does not read or parse has been reported by what read it first
      return [];
    }
  });
}

/**
 * The directory the schema says its relative paths resolve against, when it says so
 * in a way that can be read.
 *
 * `import.meta.dirname` is the directory of the module it is written in, an
 * absolute string literal is itself, and `join()` or `resolve()` from `node:path`
 * over one of those and string literals is what it computes (SIG-1531). Anything
 * else -- another call, a name, a relative string, a `baseDir` a later spread may
 * have replaced -- is not known, and a build that guessed would resolve a path to
 * a directory the app never meant.
 *
 * @param parsed - The module.
 * @param schema - The schema's object literal.
 * @param lacks - Whether a name visibly holds no key.
 * @param windows - Whether to apply the Windows rule to a string literal, which on Windows
 *   has to carry a drive or be a UNC name; this platform's by default. A test asks both
 *   answers from any machine (SIG-1043).
 * @returns The directory, or `undefined`.
 */
export function baseDirIn(
  parsed: ParsedModule,
  schema: Parameters<typeof flatten>[0],
  lacks: ReturnType<typeof lacksResolver>,
  windows?: boolean
): string | undefined {
  const field = fieldOf(flatten(schema, sealedResolver(parsed)), 'baseDir', lacks);
  if (field.kind !== 'written') {
    return undefined;
  }

  return dirOf(parsed, field.node, windows);
}

/**
 * The directory a `baseDir` value names, whatever may replace it later.
 *
 * @param parsed - The module.
 * @param property - The property that spells it.
 * @param windows - As for `baseDirIn()`.
 * @returns The directory, or `undefined` for a value this cannot read.
 */
export function writtenBaseDir(
  parsed: ParsedModule,
  property: Property,
  windows?: boolean
): string | undefined {
  return property.kind === 'init' && !property.method
    ? dirOf(parsed, property.value as Expression, windows)
    : undefined;
}

/**
 * The directory an expression names.
 *
 * @param parsed - The module.
 * @param node - The expression.
 * @param windows - As for `baseDirIn()`.
 * @returns The directory, or `undefined`.
 */
function dirOf(parsed: ParsedModule, node: Expression, windows?: boolean): string | undefined {
  const value = unwrapShallow(node);
  return value.type === 'CallExpression'
    ? joinedDir(parsed, value, windows)
    : writtenDir(parsed, value, windows);
}

/**
 * The directory `import.meta.dirname` or an absolute string literal names.
 *
 * @param parsed - The module.
 * @param value - The expression.
 * @param windows - As for `baseDirIn()`.
 * @returns The directory, or `undefined`.
 */
function writtenDir(
  parsed: ParsedModule,
  value: Expression,
  windows?: boolean
): string | undefined {
  if (
    value.type === 'MemberExpression' &&
    !value.computed &&
    value.object.type === 'MetaProperty' &&
    value.object.meta.name === 'import' &&
    value.object.property.name === 'meta' &&
    value.property.type === 'Identifier' &&
    value.property.name === 'dirname'
  ) {
    return dirname(parsed.file);
  }

  const text = literalString(value);
  return text !== undefined && isFullyQualified(text, windows) ? text : undefined;
}

/**
 * What `join()` or `resolve()` from `node:path` computes, over a directory
 * `writtenDir()` reads and string literals.
 *
 * @param parsed - The module.
 * @param call - The call.
 * @param windows - As for `baseDirIn()`.
 * @returns The directory, or `undefined`.
 */
function joinedDir(
  parsed: ParsedModule,
  call: Extract<Expression, { type: 'CallExpression' }>,
  windows?: boolean
): string | undefined {
  const { callee } = call;
  let local: string | undefined;
  let member: string | undefined;
  if (callee.type === 'Identifier') {
    local = callee.name;
  } else if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier'
  ) {
    local = callee.object.name;
    member = callee.property.name;
  }

  const from = local === undefined ? undefined : importedAs(parsed, local);
  if (!from || (from.specifier !== 'node:path' && from.specifier !== 'path')) {
    return undefined;
  }

  const whole = from.name === '*' || from.name === 'default';
  const name = member === undefined ? from.name : whole ? member : undefined;
  if (name !== 'join' && name !== 'resolve') {
    return undefined;
  }

  const [first, ...rest] = call.arguments;
  const dir =
    first && first.type !== 'SpreadElement'
      ? writtenDir(parsed, unwrapShallow(first), windows)
      : undefined;
  const parts = rest.map((part) =>
    part.type === 'SpreadElement' ? undefined : literalString(part)
  );
  if (dir === undefined || parts.includes(undefined)) {
    return undefined;
  }

  return (name === 'join' ? join : resolve)(dir, ...(parts as string[]));
}

/**
 * Whether a schema, or a command, is seen to set no `baseDir` at all.
 *
 * Not the same question as `baseDirIn()`, which answers `undefined` for one that is set and cannot
 * be read as well. A warning has to be certain, so this is `false` for that one.
 *
 * @param parsed - The module.
 * @param declaration - The object literal.
 * @param lacks - Whether a name visibly holds no key.
 * @returns Whether it sets none.
 */
export function setsNoBaseDir(
  parsed: ParsedModule,
  declaration: Parameters<typeof flatten>[0],
  lacks: Lacks
): boolean {
  const field = fieldOf(flatten(declaration, sealedResolver(parsed)), 'baseDir', lacks);
  return field.kind === 'absent' || (field.kind === 'written' && isNoBaseDir(field.node));
}

/**
 * Whether a path names one place wherever the process is standing.
 *
 * An absolute path does, except on Windows, where `/opt/ext` is rooted and **has no
 * drive**: it is on whichever drive the working directory is on, and `resolve(base, '/x')`
 * takes the base's. A build on `C:` and an app on `D:` would read two different
 * directories, so such a path is not known and is not bundled. One with a drive letter, or
 * a UNC name, is.
 *
 * @param path - The path as written.
 * @param windows - Whether to apply the Windows rule; this platform's by default.
 * @returns Whether it is.
 */
export function isFullyQualified(
  path: string,
  windows: boolean = process.platform === 'win32'
): boolean {
  if (!windows) {
    // the POSIX rule, whatever this host is, so `false` means the same on every machine
    return posix.isAbsolute(path);
  }
  return /^(?:[A-Za-z]:[\\/]|[\\/]{2})/u.test(path);
}

/**
 * A member whose key is a numeric literal, with the key written as the string it is.
 *
 * Done to the members before anything reads a key, so that `fieldOf()` and
 * `propertyKey()` see one spelling: `1.0` and `0x1` are `'1'`.
 *
 * @param member - A member of an object literal.
 * @returns The member, rewritten when its key is a number.
 */
function numbered(member: Member): Member {
  if (member.type === 'SpreadElement' || propertyKey(member) !== undefined) {
    return member;
  }

  const key = spelledKey(member);
  return key === undefined
    ? member
    : ({ ...member, key: { ...member.key, raw: JSON.stringify(key), value: key } } as Property);
}

/** Whether an export's name is `default`, spelled as an identifier or as a string. */
function isDefaultName(name: { type: string; name?: string; value?: unknown } | null): boolean {
  return name?.type === 'Identifier' ? name.name === 'default' : name?.value === 'default';
}

/**
 * The object literal a module exports as the schema, and the binding it was reached through.
 *
 * @param parsed - The module.
 * @param name - The export that is the schema. Absent, the module is read as the generated
 *   entry reads one, which takes `default ?? schema`: its default export, and its `schema`
 *   export only where there is no default to win.
 * @returns The literal and the binding, as `defaultObject()` answers.
 */
function exportedObject(parsed: ParsedModule, name?: string): DefaultObject | undefined {
  // `calls: false`: a wrapper around the literal may return anything
  const defaulted = (): DefaultObject | undefined => defaultObject(parsed, [], { calls: false });

  if (name === 'default') {
    return defaulted();
  }

  if (name === undefined) {
    return hasDefaultExport(parsed) ? defaulted() : namedObject(parsed, 'schema');
  }

  return namedObject(parsed, name);
}

/** Whether a module exports a default, by any of the spellings of one. */
function hasDefaultExport(parsed: ParsedModule): boolean {
  return parsed.program.body.some(
    (node) =>
      node.type === 'ExportDefaultDeclaration' ||
      (node.type === 'ExportAllDeclaration' && isDefaultName(node.exported)) ||
      (node.type === 'ExportNamedDeclaration' &&
        node.specifiers.some((spec) => isDefaultName(spec.exported)))
  );
}

/**
 * The object a named export holds: `export const name = { ... }`, or `export { name }` and
 * `export { local as name }` over a `const`.
 *
 * Read with how many times the binding is named by the export itself, because the binding is
 * known only if nothing else is done to it, as for a default export.
 *
 * @param parsed - The module.
 * @param name - The export.
 * @returns The literal, or `undefined` when the export is not one, is written more than once,
 *   or is something else done to.
 */
function namedObject(parsed: ParsedModule, name: string): DefaultObject | undefined {
  const names = parsed.program.body.flatMap((node): { allowed: number; local: string }[] => {
    if (node.type !== 'ExportNamedDeclaration') {
      return [];
    }
    if (node.declaration?.type === 'VariableDeclaration') {
      return node.declaration.declarations.flatMap((each) =>
        each.id.type === 'Identifier' && each.id.name === name ? [{ allowed: 1, local: name }] : []
      );
    }
    return node.source
      ? []
      : node.specifiers.flatMap((spec) =>
          spec.exported.type === 'Identifier' &&
          spec.exported.name === name &&
          spec.local.type === 'Identifier'
            ? // the declaration, the local name, and the exported one when it is the same word
              [{ allowed: spec.local.name === name ? 3 : 2, local: spec.local.name }]
            : []
        );
  });
  const [only] = names;
  const object = names.length === 1 ? bindingObject(parsed, only!.local, false) : undefined;

  return object && mentions(parsed, only!.local) <= only!.allowed ? { object } : undefined;
}

/**
 * One entry, as the object the map evaluates to has it.
 *
 * @param parsed - The module.
 * @param members - The map's members.
 * @param key - The key.
 * @param lacks - Whether a name visibly holds no `key`.
 * @returns The entry.
 */
function entryOf(
  parsed: ParsedModule,
  members: readonly Member[],
  key: string,
  lacks: ReturnType<typeof lacksResolver>
): SchemaExtension {
  const field = fieldOf(members, key, lacks);
  // where the spelling that runs is, which is the one the warning quotes
  const spelled = members.findLast(
    (member): member is Property => member.type !== 'SpreadElement' && propertyKey(member) === key
  )!;
  const node = (field.kind === 'written' ? field.node : spelled.value) as Expression;
  const { column, line } = locate(parsed, spelled.start);
  const unread: SchemaExtension = { column, key, line, literal: false, node };

  if (field.kind !== 'written') {
    return unread;
  }

  const value = unwrapShallow(field.node);
  const text = literalString(value);
  if (text !== undefined) {
    return { ...unread, literal: true, value: text };
  }

  if (value.type !== 'ObjectExpression') {
    return unread;
  }

  const path = fieldOf(flatten(value, sealedResolver(parsed)), 'path', lacks);
  const written = path.kind === 'written' ? literalString(path.node) : undefined;
  return written === undefined ? unread : { ...unread, literal: true, value: { path: written } };
}

/**
 * Warns about each literal entry that does not name the same thing wherever the app is run: a
 * relative path, which works from source and is not found once the app is built, and a package
 * name beside no `baseDir`, which is looked up from the directory the app is run in.
 *
 * A relative path in the schema's `extensions` is resolved **when the app runs**,
 * against the schema's `baseDir` or else the working directory, and `sigil build`
 * bakes `commands` and copies nothing else into `dist/`. With `baseDir:
 * import.meta.dirname` the directory a built app resolves against is
 * `dist/chunks/`, and without one it is wherever the person is standing.
 *
 * A command's is the same once built (SIG-1033): from source it is resolved against the
 * directory its module is in, and a built command module is a chunk of the bundle with no
 * file to be beside.
 *
 * A package name is looked for in the `node_modules` of that directory and every one above it
 * (SIG-1415), so with no `baseDir` an app run inside a cloned repository runs the repository's
 * package of that name. Which values are names is the runtime's `extensionPackageName()`.
 *
 * What the build **does** bundle is not reported (SIG-1012): a sigil extension with a
 * relative path or a package name and a base the source states is resolved when the app is built,
 * so it means what it meant from source. `settled` names those, and the ones the build tried
 * and said something more specific about.
 *
 * A warning rather than an error: the app may be one that really is run beside its
 * extensions (a tool that mounts the ones in the project it is run in), and a
 * computed path is never reported -- the author has said they compute it. A `baseDir` that is
 * set and cannot be read is the same, for a package name.
 *
 * @param app - The app.
 * @param commands - The commands of its tree, whose modules' `extensions` are read too.
 * @param settled - The entries the build bundles, or has reported on, by `settledKey()`.
 * @param ownBin - Whether the app's own executable is being built (`--bin`), which writes
 *   no entry to bundle into: nothing is bundled and the message says so.
 * @returns One warning per such entry, the schema's first and then each command's, in
 *   source order.
 */
export function checkRelativeExtensions(
  app: DiscoveredApp,
  commands: readonly ResolvedCommand[],
  settled: ReadonlySet<string> = new Set(),
  ownBin: boolean = false
): Diagnostic[] {
  const schema = readSchemaExtensions(app);
  const diagnostics: Diagnostic[] = [];

  for (const map of [...(schema ? [schema] : []), ...readCommandExtensions(commands)]) {
    for (const entry of map.entries) {
      const path = typeof entry.value === 'string' ? entry.value : entry.value?.path;
      if (path === undefined || settled.has(settledKey(map, entry))) {
        continue;
      }

      let problem: string;
      if (isRelativeExtensionPath(path)) {
        problem =
          `is the relative path "${escapeControls(path)}", ` +
          (map.command === undefined
            ? schemaAdvice(ownBin)
            : map.loaded
              ? loadedAdvice(ownBin)
              : commandAdvice(ownBin));
      } else if (map.noBaseDir && extensionPackageName(path) !== undefined) {
        problem = `is the package "${escapeControls(path)}" and ${packageAdvice(map)}`;
      } else {
        continue;
      }

      diagnostics.push({
        column: entry.column,
        file: map.file,
        line: entry.line,
        message: `the "${escapeControls(entry.key)}" extension ${problem}`,
        severity: 'warning',
      });
    }
  }

  return diagnostics;
}

/**
 * What to say about a package name beside no `baseDir`, after the name.
 *
 * @param map - The map the name is in, which is one with `noBaseDir`.
 * @returns What goes wrong, and the line that fixes it.
 */
export function packageAdvice(map: SchemaExtensions): string {
  const runs =
    'an app run inside a cloned repository runs the package of that name the repository holds. ';
  if (map.command === undefined) {
    return (
      'the schema sets no `baseDir`, so it is looked up from the directory the app is run in: ' +
      runs +
      'Add `baseDir: import.meta.dirname` to the schema'
    );
  }

  const looked = map.loaded
    ? 'it is looked up from the directory the app is run in: '
    : "from source it is looked up from the directory the command's module is in, and once built " +
      'from the directory the app is run in: ';
  return (
    'the command sets no `baseDir`, so ' +
    looked +
    runs +
    "Add `baseDir: import.meta.dirname` to the module's default export"
  );
}

/** What to say about a relative path in the schema's `extensions`, after the path. */
function schemaAdvice(ownBin: boolean): string {
  return (
    'which is resolved when the app runs -- against `baseDir`, or the working directory when ' +
    'there is none -- and sigil build copies nothing into dist/. With `baseDir: ' +
    'import.meta.dirname` the directory it is resolved against is `dist/chunks/` once built, so ' +
    'a path that works from source is reported as not found. Use `installedExtensions(dir)`, an ' +
    'absolute path, or a path the app computes (`resolve()` against the working directory, say). ' +
    (ownBin
      ? "Nothing is bundled under `--bin`: the app's own executable calls `main()` with its own schema"
      : 'A sigil extension is not affected when the schema sets `baseDir: import.meta.dirname`: ' +
        'the build bundles it into the app, and a path with no `baseDir` the build can read is ' +
        "the working directory's and is not bundled. A Node program or an executable is run from " +
        'disk and is never bundled')
  );
}

/** What to say about a relative path in the `extensions` of a command a `load` imports. */
function loadedAdvice(ownBin: boolean): string {
  return (
    'which is resolved when the app runs, against the `baseDir` the command sets or else the ' +
    'working directory, and sigil build copies nothing into dist/. With `baseDir: ' +
    'import.meta.dirname` that is `dist/chunks/` once built. Use `installedExtensions(dir)`, an ' +
    'absolute path, or a path the app computes (`resolve()` against the working directory, ' +
    'say). ' +
    (ownBin
      ? "Nothing is bundled under `--bin`: the app's own executable calls `main()` with its own schema"
      : 'A sigil extension is bundled into the app when the command sets `baseDir: ' +
        'import.meta.dirname` or an absolute `baseDir`; a path with no `baseDir` the build can ' +
        "read is the working directory's and is not bundled. A Node program or an executable is run " +
        'from disk and is never bundled')
  );
}

/** What to say about a relative path in a command's `extensions`, after the path. */
function commandAdvice(ownBin: boolean): string {
  return (
    "which is resolved when the app runs, against the directory the command's module is in " +
    'from source. Once built the module is a chunk of the bundle and has no directory: the path ' +
    "is the working directory's, or the `baseDir` the command sets, which is `dist/chunks/` for " +
    '`import.meta.dirname`, and sigil build copies nothing into dist/. Use ' +
    '`installedExtensions(dir)`, an absolute path, or a path the app computes (`resolve()` ' +
    'against the working directory, say). ' +
    (ownBin
      ? "Nothing is bundled under `--bin`: the app's own executable calls `main()` with its own schema"
      : 'A sigil extension is not affected: the build bundles it into the app, resolved against its ' +
        "command module's directory. A Node program or an executable is run from disk and is " +
        'never bundled')
  );
}
