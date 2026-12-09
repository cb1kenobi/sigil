/**
 * What a schema's `extensions` says, read off source and never run (SIG-1015).
 *
 * `commands` is read by the build and baked into the bundle, so a path in it works
 * wherever the built app is. `extensions` was read by nothing: the build knew only
 * the app's own `sigil` manifest key. This is the reader, and it is a module of its
 * own with a small surface because two things ask it -- the warning about a
 * relative path below, and the build that bundles a literal sigil extension.
 *
 * ```ts
 * readSchemaExtensions(app): SchemaExtensions | undefined
 * extensionsIn(parsed): SchemaExtensions | undefined
 * isRelativeExtensionPath(path): boolean
 * checkRelativeExtensions(app): Diagnostic[]
 * ```
 *
 * ## What is read, and what is certain
 *
 * The schema is the default-exported object literal of the module that holds it
 * (`schemaModule()`), followed to a module-scope `const` -- and a `const` named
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
 * ## Only the schema's own map
 *
 * `Command.extensions` exists too, in a command module or an inline command, and is
 * not read: a command module is read by the command tree and a different pass owns
 * it. Everything below says "the schema's" for that reason.
 */

import { sealedResolver, lacksResolver } from './bindings.ts';
import type { Diagnostic } from './diagnostic.ts';
import type { DiscoveredApp } from './discover.ts';
import { defaultObject } from './extract.ts';
import {
  bindingObject,
  fieldOf,
  flatten,
  literalString,
  propertyKey,
  unwrapShallow,
  type Member,
  type Property,
} from './literals.ts';
import { isProtoSetter, mentions } from './main-settings.ts';
import { locate, parseModule, type ParsedModule } from './parse-module.ts';
import { schemaModule } from './schema-module.ts';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { readFileSync } from 'node:fs';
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
   * `false` when a spread of something that is not a literal, or a key computed by
   * an expression, may add entries that are not listed -- as `...installedExtensions(dir)`
   * does, which is the ordinary way to write one.
   */
  readonly complete: boolean;
  /** The entries that are written down, in the order the object lists its keys. */
  readonly entries: readonly SchemaExtension[];
  /** The module the schema is written in. */
  readonly file: string;
}

/**
 * Whether a path is relative without a doubt.
 *
 * It starts with `./` or `../` (or the backslash spellings, which a Windows path
 * is written with), or is exactly `.` or `..`. A bare word such as
 * `extensions/shout.mjs` is **not** called relative here, though the loader today
 * resolves it like one: an `extensions` string that is a bare word is read as a
 * package name by the rule SIG-999 gives it, and a warning that has to be right
 * under both rules says nothing about the ambiguous spelling.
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
    const file = schemaModule(app.entry);
    // the `schema` export is the schema only of the entry itself: a module the walk followed a
    // named import into may export it beside the one the app uses
    return extensionsIn(parseModule(file, readFileSync(file, 'utf-8')), {
      namedExport: file === app.entry,
    });
  } catch {
    // a module that does not read or parse has been reported by what read it first
    return undefined;
  }
}

/**
 * Reads the `extensions` of the schema a module default-exports.
 *
 * @param parsed - The module.
 * @param options - `namedExport`: also read an `export const schema` (or `export { schema }`) where
 *   there is no default export, which is what the generated entry takes (`default ?? schema`). Off
 *   by default, because a module a named import was followed into may export `schema` beside the
 *   schema the app uses.
 * @returns What it says. `undefined` when there is no schema literal, or it does not
 *   spell `extensions`; `{ complete: false, entries: [] }` when it does and the value
 *   is not a literal map (`installedExtensions(dir)` on its own, say).
 */
export function extensionsIn(
  parsed: ParsedModule,
  options: { readonly namedExport?: boolean } = {}
): SchemaExtensions | undefined {
  // `calls: false`: a wrapper around the literal may return anything
  const found =
    defaultObject(parsed, [], { calls: false }) ??
    (options.namedExport ? exportedSchema(parsed) : undefined);
  if (!found) {
    return undefined;
  }

  // the schema is known only if nothing else is done to it: `schema.extensions = ...`
  // names the binding a third time, and so does anything else that could write
  if (found.binding !== undefined && mentions(parsed, found.binding) > 2) {
    return undefined;
  }

  const lacks = lacksResolver(parsed);
  const field = fieldOf(flatten(found.object, sealedResolver(parsed)), 'extensions', lacks);
  const file = parsed.file;

  if (field.kind === 'absent') {
    return undefined;
  }

  const map = field.kind === 'written' ? unwrapShallow(field.node) : undefined;
  if (map?.type !== 'ObjectExpression') {
    return { complete: false, entries: [], file };
  }

  // a numeric key is the string it is spelled as (`1.0` and `0x1` are `'1'`), so `{ '1': a, 1: b }`
  // is one key and the last spelling wins, as it does for the object
  const members = flatten(map, sealedResolver(parsed)).map(numbered);
  const entries: SchemaExtension[] = [];
  let complete = true;

  for (const member of members) {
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

    entries.push(entryOf(parsed, members, key, lacks));
  }

  return { complete, entries, file };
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
  if (member.type === 'SpreadElement' || member.computed || member.key.type !== 'Literal') {
    return member;
  }

  const { value } = member.key;
  return typeof value === 'number' || typeof value === 'bigint'
    ? ({
        ...member,
        key: { ...member.key, raw: JSON.stringify(String(value)), value: String(value) },
      } as Property)
    : member;
}

/**
 * The object an `export const schema` holds, when the module has no default export.
 *
 * The generated entry takes `default ?? schema`, so `schema` is read only where there is no
 * default to win.
 *
 * @param parsed - The module.
 * @returns The literal and the binding, as `defaultObject()` answers.
 */
/** Whether an export's name is `default`, spelled as an identifier or as a string. */
function isDefaultName(name: { type: string; name?: string; value?: unknown } | null): boolean {
  return name?.type === 'Identifier' ? name.name === 'default' : name?.value === 'default';
}

function exportedSchema(parsed: ParsedModule): ReturnType<typeof defaultObject> {
  const hasDefault = parsed.program.body.some(
    (node) =>
      node.type === 'ExportDefaultDeclaration' ||
      (node.type === 'ExportAllDeclaration' && isDefaultName(node.exported)) ||
      (node.type === 'ExportNamedDeclaration' &&
        node.specifiers.some((spec) => isDefaultName(spec.exported)))
  );
  // `export const schema = ...`, or `export { schema }` / `export { local as schema }`, with how
  // many times the binding is named by the export itself: the binding is known only if
  // nothing else is done to it, as for a default export
  const names = parsed.program.body.flatMap((node): { allowed: number; local: string }[] => {
    if (node.type !== 'ExportNamedDeclaration') {
      return [];
    }
    if (node.declaration?.type === 'VariableDeclaration') {
      return node.declaration.declarations.flatMap((each) =>
        each.id.type === 'Identifier' && each.id.name === 'schema'
          ? [{ allowed: 1, local: 'schema' }]
          : []
      );
    }
    return node.source
      ? []
      : node.specifiers.flatMap((spec) =>
          spec.exported.type === 'Identifier' &&
          spec.exported.name === 'schema' &&
          spec.local.type === 'Identifier'
            ? // the declaration, the local name, and the exported one when it is the same word
              [{ allowed: spec.local.name === 'schema' ? 3 : 2, local: spec.local.name }]
            : []
        );
  });
  const [only] = names;
  const object =
    !hasDefault && names.length === 1 ? bindingObject(parsed, only!.local, false) : undefined;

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
 * Warns about each literal entry whose path is relative, which works from source
 * and is not found once the app is built.
 *
 * A relative path in `extensions` is resolved **when the app runs**, against the
 * schema's `baseDir` or else the working directory, and `sigil build` bakes
 * `commands` and copies nothing else into `dist/`. With `baseDir:
 * import.meta.dirname` the directory a built app resolves against is
 * `dist/chunks/`, and without one it is wherever the person is standing.
 *
 * A warning rather than an error: the app may be one that really is run beside its
 * extensions (a tool that mounts the ones in the project it is run in), and a
 * computed path is never reported -- the author has said they compute it.
 *
 * @param app - The app.
 * @returns One warning per relative entry, in source order.
 */
export function checkRelativeExtensions(app: DiscoveredApp): Diagnostic[] {
  const found = readSchemaExtensions(app);
  if (!found) {
    return [];
  }

  const diagnostics: Diagnostic[] = [];
  for (const entry of found.entries) {
    const path = typeof entry.value === 'string' ? entry.value : entry.value?.path;
    if (path === undefined || !isRelativeExtensionPath(path)) {
      continue;
    }

    diagnostics.push({
      column: entry.column,
      file: found.file,
      line: entry.line,
      message:
        `the "${escapeControls(entry.key)}" extension is the relative path ` +
        `"${escapeControls(path)}", which is resolved when the app runs -- against ` +
        '`baseDir`, or the working directory when there is none -- and sigil build copies ' +
        'nothing into dist/. With `baseDir: import.meta.dirname` the directory it is resolved ' +
        'against is `dist/chunks/` once built, so a path that works from source is reported as ' +
        'not found. Use `installedExtensions(dir)`, an absolute path, a path the app computes ' +
        '(`resolve()` against the working directory, say), or bundle it into the build, which ' +
        'it does not do yet',
      severity: 'warning',
    });
  }

  return diagnostics;
}
