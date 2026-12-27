/**
 * What a directory of commands routes to, as data.
 *
 * The rules live here rather than inside the walk that uses them, because
 * there are two walks. The runtime's is `loadCommandDir()`, which reads one
 * level when argv names it and turns each route into a command. The build's is
 * `sigil build`, which reads every level ahead of time and turns each route
 * into a line of a generated schema. Those two have to agree exactly or an app
 * routes differently bundled and unbundled -- the one divergence a user cannot
 * debug, because both halves are behaving as designed.
 *
 * So neither of them decides anything. `readRoutes()` answers "what is in this
 * directory" once, and what either caller does with the answer is its own
 * business: the name a route claims, the file behind it, the collision between
 * two routes claiming one name, the `index` module that is the directory
 * itself, and the package that renames itself are all settled here. This is the
 * same reason `LAYOUT_PROPERTIES` sits next to the property table and the
 * colour properties are read off it rather than listed again -- a second copy
 * of a rule is a rule that drifts, and this one drifts into an app that works
 * until it is built.
 *
 * Nothing here builds a command or imports a module. Every answer is a
 * `readdir`, a `stat`, a `package.json` read per subdirectory that has one,
 * and at most one `commands.json` read per level, which is what lets the build
 * ask about a tree it is compiling and the runtime ask about a level it is
 * about to match.
 *
 * This file is also the entry `@ttylabs/sigil/internal/routes` is built from, which is
 * the subpath `sigil build` reads the runtime's rules through -- so the other
 * rules the build has to apply exactly as the runtime does are re-exported
 * below rather than given a subpath each: how a name string is read, and the
 * words a placeholder's `desc`, `hidden`, `default` and `passthrough` are refused in
 * (SIG-421).
 */

import { parseJsonc } from '../../config/jsonc.js';
import { inEnglish } from '../../i18n/engine.js';
import { byCodeUnit } from '../../util/by-code-unit.js';
import { isCLIError } from '../../util/cli-error.js';
import { errorMessage } from '../../util/error-message.js';
import { escapeControls } from '../../util/escape-controls.js';
import { type Dirent, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, parse } from 'node:path';

export { descReturnMessage, descTypeMessage } from '../../util/resolve-desc.js';
export {
  defaultTypeMessage,
  hiddenTypeMessage,
  type ParsedName,
  parseName,
  PASSTHROUGH_CONFLICTS,
  passthroughConflictMessage,
  passthroughInlineMessage,
  passthroughTypeMessage,
} from './declaration.js';
import { diagnostic } from '../../util/diagnostic.js';

/**
 * A module file, which is any of the six extensions a route may have.
 *
 * TypeScript is here because every runtime this package supports strips types
 * on its own: `engines` says node >=22.19.0 and stripping has been on by
 * default since 22.18, so there is no capability to detect and no flag to
 * document. A `.cts` is still CommonJS and a `.mts` still an ES module, since
 * stripping erases annotations and does not rewrite module syntax.
 */
const fileTypeRegExp = /^\.[cm]?[jt]s$/;

/**
 * A TypeScript extension, which is the half of `fileTypeRegExp` that needs a
 * declaration file kept out of it.
 */
const tsTypeRegExp = /^\.[cm]?ts$/;

/**
 * The basename of the module that declares a directory's own command, as
 * opposed to one of the commands inside it.
 */
export const INDEX_NAME = 'index';

/**
 * The file a directory of commands is described in, as `commands.json` or as
 * `commands.jsonc`.
 *
 * One list, read by both walks, so that the runtime and `sigil build` cannot
 * come to disagree about what the file is called. Either name is read as
 * JSONC, which is the rule `sigil.json` already follows: the extension is a
 * preference rather than a statement about the bytes. Both in one directory is
 * refused rather than one of them winning, for the reason two `index` modules
 * are -- whichever one is not read is a file somebody edits to no effect.
 *
 * Neither is a route, because `.json` is not one of the six route extensions.
 */
export const MANIFEST_FILES = ['commands.json', 'commands.jsonc'] as const;

/**
 * What a `commands.json` says about one route: the four properties a
 * placeholder already takes, meaning what they mean there.
 */
export interface RouteEntry {
  /** Extra spellings that route to the command, and stay out of help. */
  readonly alias?: readonly string[];
  /** Whether it runs when argv names none of its siblings. */
  readonly default?: boolean;
  /** What help shows before the module loads. */
  readonly desc?: string;
  /**
   * The feature the command belongs to. Here and not in the module, because the parent lists
   * a routed command by name before its module is read: a gate only the module declared
   * would leak the name of a command that is off.
   */
  readonly feature?: string;
  /** Whether help leaves it out. */
  readonly hidden?: boolean;
}

/** A `commands.json`, read and checked. */
export interface RouteManifest {
  /** What it says, keyed by route name. */
  readonly entries: ReadonlyMap<string, RouteEntry>;
  /** Where it is, for a message. */
  readonly file: string;
  /**
   * A property an entry carries that is none of the four, which is ignored.
   *
   * Ignored rather than refused, which is the rule for an entry naming no
   * route: an app runs exactly as it would without it, and it is `sigil check`
   * and `sigil build` that say so -- a misspelt `"aliases"` is a spelling that
   * does not route, and that must not be silent.
   */
  readonly unknown: readonly { readonly name: string; readonly property: string }[];
}

/** The properties an entry may carry, so the set is one list. */
const ENTRY_PROPERTIES: ReadonlySet<string> = new Set([
  'alias',
  'default',
  'desc',
  'feature',
  'hidden',
]);

/** What kind of thing a route is, which is what says how to load it. */
export type RouteKind = 'directory' | 'module' | 'package';

/** One route in a command directory. */
export interface Route {
  /** Extra spellings, from the directory's `commands.json`. */
  readonly alias?: readonly string[];
  /** Whether it is the default, from the directory's `commands.json`. */
  readonly default?: boolean;
  /**
   * What the route says it does, which only a file read can answer here.
   *
   * A package describes itself in its `package.json`, and any route may be
   * described by the `commands.json` beside it. Every other description is
   * inside the module, which is why it is `undefined` without one and why the
   * build lifts it statically. A package's manifest beats an entry, because
   * that read is free and cannot go stale.
   */
  readonly desc?: string;
  /** The feature it belongs to, from the directory's `commands.json`. */
  readonly feature?: string;
  /** Whether it is hidden, from the directory's `commands.json`. */
  readonly hidden?: boolean;
  /** Which of the three things this route is. */
  readonly kind: RouteKind;
  /** The command name, after a package has had its say. */
  readonly name: string;
  /**
   * The module for a `module` or a `package`, the directory for a `directory`.
   *
   * A package resolves to its entry module rather than to its directory,
   * because its `exports` is what says which module is the command -- the
   * files beside it are internals and are never walked for routes.
   */
  readonly path: string;
}

/** One level of a command directory, resolved. */
export interface DirectoryRoutes {
  /**
   * The `index` module, which is this directory's own command rather than one
   * inside it.
   */
  readonly index?: string;
  /** The directory's `commands.json`, already applied to `routes`. */
  readonly manifest?: RouteManifest;
  /** Every route inside, sorted, with no two claiming one name. */
  readonly routes: readonly Route[];
  /**
   * The entries of `manifest` that name no route, which the runtime ignores:
   * an entry describes and aliases a command and never creates one.
   */
  readonly stale: readonly string[];
}

/** What a package says about itself, read rather than imported. */
export interface PackageRoute {
  readonly description?: string;
  readonly entryFile: string;
  readonly name?: unknown;
}

/**
 * Whether a directory entry is deliberately not a route.
 *
 * Two prefixes, and they are not the same kind of statement. A `.` is not a
 * route because nothing that starts with one ever was: `.gitkeep`,
 * `.DS_Store`, and a `.git` directory all end up beside command modules and
 * none of them is a command anybody wrote. A `_` is not a route because
 * somebody *said* so -- it is the one way to put a helper module, a fixture, a
 * shared component, or a `__tests__` directory inside a `commands/` tree
 * without it becoming a command. Without it, `commands/_helpers.js` is a
 * command called `_helpers`, which is a footgun the moment a routes tree is
 * the normal way to write an app.
 *
 * It is the prefix and only the prefix, so `my_command.js` is `my_command` and
 * a name is never searched for an underscore in the middle of it.
 *
 * **This is a rule about a walk, not about a path somebody wrote.** A
 * declaration naming `'./_helpers.js'` is an explicit statement and gets the
 * command it asked for, which is the same asymmetry already recorded for a
 * path nobody named being a directory *of* commands while a path somebody
 * named is *one* command. That is why the check is here and in `indexEntry()`,
 * and deliberately not inside `moduleName()` -- which is asked about full
 * paths from a declaration as well as about entries from a listing, and could
 * not tell the two apart.
 *
 * @param name - The entry's own name, not a path.
 * @returns Whether to skip it.
 */
export function isPrivateRoute(name: string): boolean {
  return name.startsWith('.') || name.startsWith('_');
}

/** Where an error raised by a walk says the problem is, for a report that locates it. */
const ROUTE_ERROR_PATH = Symbol('routeErrorPath');

/**
 * The path a refusal from the walk is about, when it names one.
 *
 * `sigil check` reports a diagnostic at a file, and the walk is asked about the
 * whole commands directory, so without this every refusal was located at that
 * directory however deep the cause was. The message carries the path as well;
 * this is the same answer as data (SIG-1350).
 *
 * @param error - Whatever was thrown.
 * @returns The path, or `undefined` when the error names none.
 */
export function routeErrorPath(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const path = (error as { [ROUTE_ERROR_PATH]?: unknown })[ROUTE_ERROR_PATH];
  return typeof path === 'string' ? path : undefined;
}

/**
 * Reads a directory, or answers `undefined` for anything that is not one.
 *
 * @param dir - The path to read.
 * @returns Its entries, or `undefined`.
 */
export function readDirectory(dir: string): Dirent[] | undefined {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    // not a directory, or not there
    return undefined;
  }
}

/**
 * Whether a directory entry is itself a directory.
 *
 * @param entry - The entry.
 * @param dir - The directory it came from.
 * @returns Whether to walk it.
 */
export function isDirectoryEntry(entry: Dirent, dir: string): boolean {
  if (entry.isDirectory()) {
    return true;
  }

  // a `Dirent` reports a symlink as a symlink whatever it points at, and a
  // symlinked directory of commands is still a directory of commands
  if (entry.isSymbolicLink()) {
    try {
      return statSync(join(dir, entry.name)).isDirectory();
    } catch {
      // a broken link points at nothing
      return false;
    }
  }

  return false;
}

/**
 * The command name a directory entry routes to.
 *
 * @param entry - The entry.
 * @param dir - The directory it came from.
 * @param isDir - Whether it is a directory, when the caller already asked.
 * @returns The name, or `undefined` when the entry is not a route at all.
 */
export function routeName(
  entry: Dirent,
  dir: string,
  isDir: boolean = isDirectoryEntry(entry, dir)
): string | undefined {
  if (isPrivateRoute(entry.name)) {
    return undefined;
  }

  if (isDir) {
    return entry.name;
  }

  return moduleName(entry.name);
}

/**
 * The command a module filename names, or `undefined` when it names none.
 *
 * @param filename - The file's own name, or a path ending in it.
 * @returns The name, without the extension.
 */
export function moduleName(filename: string): string | undefined {
  const { ext, name } = parse(filename);

  if (!name || !ext || !fileTypeRegExp.test(ext)) {
    return undefined;
  }

  // `build.d.ts` parses as a name of `build.d` and an extension of `.ts`, so
  // left alone a declaration file is a command called `build.d` -- and beside
  // the `build.js` it describes it is a second claim on `build`, which is the
  // collision error on a directory that has nothing wrong with it. Compiled
  // output is the ordinary way to end up with both
  if (tsTypeRegExp.test(ext) && name.endsWith('.d')) {
    return undefined;
  }

  return name;
}

/**
 * The `index` module in a directory listing, if there is one.
 *
 * @param dir - The directory.
 * @param entries - Its listing.
 * @returns The path to the index module, or `undefined`.
 */
export function indexEntry(dir: string, entries: Dirent[]): string | undefined {
  // `isPrivateRoute()` is asked here as well as in `routeName()`, and that is
  // one rule with two readers rather than two rules: a `_index.js` is a helper
  // somebody deliberately kept out of the tree, and the directory's own
  // command is a route like any other -- so the prefix has to take it too, or
  // `_` would hide a module from the listing and then load it as the
  // directory itself
  //
  // a directory is never a module, whatever it is called: `index.mjs/` is a
  // route named `index.mjs` and was also being read as the directory's own
  // command, so one entry was two routes (SIG-1350)
  const found = entries.filter(
    (entry) =>
      !isPrivateRoute(entry.name) &&
      moduleName(entry.name) === INDEX_NAME &&
      !isDirectoryEntry(entry, dir)
  );

  // two of them is the ambiguity two routes of one name already is, said about
  // the directory itself: an `index.ts` beside a stale `index.js` is a
  // directory with two answers, and picking one by a preference order is how
  // somebody edits the file that is not being loaded
  if (found.length > 1) {
    const names = found.map((entry) => `"${entry.name}"`).sort();
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_NAME_TAKEN',
      `Directory "${escapeControls(dir)}" has more than one index module: ${escapeControls(names.join(', '))}`
    );
  }

  return found.length ? join(dir, found[0]!.name) : undefined;
}

/**
 * Resolves a package's `exports` to the relative paths worth trying, best first.
 *
 * An `exports` map nests: `"."` holds a conditions object, a condition holds
 * another, and an array is a fallback list. Unwrapping exactly one level --
 * `exports['.'] || exports.default` -- left a plain object for the ordinary
 * `{ ".": { "import": "./index.js" } }`, which then reached `join()` as
 * `[object Object]` and reported the package as having no valid export.
 *
 * Every candidate is returned rather than the first one, because a fallback list
 * means "the first of these that works" and whether one works is a question about
 * the file system: the caller already walks the list looking for a file, so
 * picking here would pick a path that may not exist and call the package broken.
 *
 * Only what this loader can actually import is considered: `import` and `node`
 * before `default`, and `require` last, since a CommonJS entry still loads. The
 * conditions it cannot honor -- `browser`, `types`, a user condition -- are
 * skipped rather than guessed at.
 *
 * @param exports - The `exports` field, whatever shape it is in.
 * @param subpath - Whether a `"."` subpath is still to be taken.
 * @returns The relative paths, in the order they should be tried.
 */
function resolveEntries(exports: unknown, subpath = true): string[] {
  if (typeof exports === 'string') {
    return [exports];
  }

  if (Array.isArray(exports)) {
    return exports.flatMap((candidate) => resolveEntries(candidate, subpath));
  }

  if (!exports || typeof exports !== 'object') {
    return [];
  }

  const map = exports as Record<string, unknown>;

  // a map whose keys are subpaths is a different thing from one whose keys are
  // conditions, and `"."` is only a subpath at the top
  if (subpath && Object.hasOwn(map, '.')) {
    return resolveEntries(map['.'], false);
  }

  const entries: string[] = [];
  for (const condition of ['import', 'node', 'default', 'require']) {
    if (Object.hasOwn(map, condition)) {
      entries.push(...resolveEntries(map[condition], false));
    }
  }

  // one file reached through two conditions is still one file to try
  return [...new Set(entries)];
}

/**
 * Reads what a package says about itself, without importing it.
 *
 * Everything here is a file read and a `stat`: which module is the command,
 * what it is called, and what it does. That is what lets a package a directory
 * walk discovered cost no more than a plain directory -- it is described in
 * help by its `package.json` and imported only when it is matched.
 *
 * @param dir - The directory that may be a package.
 * @returns What it says, or `undefined` when it is not a package.
 */
export function readPackage(dir: string): PackageRoute | undefined {
  const pkgFile = join(dir, 'package.json');

  let json;
  try {
    json = readFileSync(pkgFile, 'utf-8');
  } catch {
    // no package.json, not a package
    return;
  }

  let pkgJson;
  try {
    pkgJson = JSON.parse(json);
  } catch (err) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Failed to JSON parse ${escapeControls(pkgFile)}: ${escapeControls(errorMessage(err))}`,
      {
        cause: err,
      }
    );
  }

  const { description, exports, main, name, type } = pkgJson;

  assertManifestName(name, dir);

  const entries = resolveEntries(exports);
  if (!entries.length && typeof main === 'string') {
    entries.push(main);
  }

  const filePaths = entries.length
    ? entries
    : ['index.js', 'index.mjs', 'index.cjs', 'index.ts', 'index.mts', 'index.cts'];
  let entryFile;

  for (const filepath of filePaths) {
    try {
      const file = join(dir, filepath);
      const st = statSync(file);
      if (st.isFile()) {
        entryFile = file;
        break;
      }
    } catch {
      // not a file or does not exist
    }
  }

  if (!entryFile) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Command package does not have a valid ${type === 'module' ? 'export' : 'main'}: ${escapeControls(dir)}`
    );
  }

  return { description, entryFile, name };
}

/**
 * Reads a directory's `commands.json`, if its listing holds one.
 *
 * Asked of the listing the walk already has, so a directory without one costs
 * nothing at all, and one with it costs one file read -- the same as the
 * `package.json` a package subdirectory already costs. No module is read.
 *
 * What it checks is the file's own shape: an object of objects, each property
 * the type a placeholder's is. A wrong one throws naming the file, as an invalid
 * placeholder declaration throws, and `sigil build` fails with the same message
 * because it reads the file through this. What it does not check is whether a
 * key names a route, which is the caller's to compare against the routes it
 * found, and a property it does not know, which it reports and ignores -- see
 * `RouteManifest.unknown`.
 *
 * @param dir - The directory.
 * @param entries - Its listing.
 * @returns What the file says, or `undefined` when there is none.
 * @throws If both spellings are there, if it is not JSON or JSONC, if it is not
 *   an object of objects, if a property is the wrong type, if an alias is one a
 *   route's name could not be ({@link routeNameProblem}), or if two entries are
 *   both `default`.
 */
export function readRouteManifest(dir: string, entries: Dirent[]): RouteManifest | undefined {
  const found = entries
    .filter(
      (entry) =>
        (MANIFEST_FILES as readonly string[]).includes(entry.name) && !isDirectoryEntry(entry, dir)
    )
    .map((entry) => entry.name)
    .sort();

  if (!found.length) {
    return undefined;
  }

  // two answers to one question, which is what two routes claiming one name and
  // two `index` modules already are
  if (found.length > 1) {
    throw diagnostic(
      Error,
      'SIGIL_COMMANDS_MANIFEST_INVALID',
      `Directory "${escapeControls(dir)}" has more than one commands manifest: ${found.map((name) => `"${name}"`).join(', ')}`
    );
  }

  const file = join(dir, found[0]!);
  let value: unknown;
  try {
    ({ value } = inEnglish(() => parseJsonc(readFileSync(file, 'utf-8'), file)));
  } catch (err) {
    // `parseJsonc()` is the config module's, where a file that does not parse is
    // somebody's own config and a `CLIError` says so. Here the file ships with
    // the app and is the author's declaration, so the same failure is a mistake
    // in the schema: coded like the rest of the manifest's, with the sentence
    // kept and the original as the `cause`. A file that cannot be read at all
    // is not that and passes through as the system error it is. The sentence is
    // built in English whatever catalog is active: a coded diagnostic is written
    // for the app's author and is English only (SIG-917), while the same
    // sentence in the config stores is translated for the person whose file it is
    if (!isCLIError(err)) {
      throw err;
    }
    throw diagnostic(Error, 'SIGIL_COMMANDS_MANIFEST_INVALID', err.message, { cause: err });
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw diagnostic(
      TypeError,
      'SIGIL_COMMANDS_MANIFEST_INVALID',
      `Expected ${escapeControls(file)} to be an object of commands, keyed by route name`
    );
  }

  const parsed = new Map<string, RouteEntry>();
  const unknown: { name: string; property: string }[] = [];
  let fallback: string | undefined;

  for (const [name, declared] of Object.entries(value as Record<string, unknown>)) {
    if (!declared || typeof declared !== 'object' || Array.isArray(declared)) {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected "${escapeControls(name)}" in ${escapeControls(file)} to be an object`
      );
    }

    const {
      alias,
      default: isDefault,
      desc,
      feature,
      hidden,
    } = declared as Record<string, unknown>;

    for (const property of Object.keys(declared)) {
      if (!ENTRY_PROPERTIES.has(property)) {
        unknown.push({ name, property });
      }
    }

    if (desc !== undefined && typeof desc !== 'string') {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected desc for "${escapeControls(name)}" in ${escapeControls(file)} to be a string`
      );
    }

    if (feature !== undefined && (typeof feature !== 'string' || !feature)) {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected feature for "${escapeControls(name)}" in ${escapeControls(file)} to be the name of a feature`
      );
    }

    if (hidden !== undefined && typeof hidden !== 'boolean') {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected hidden for "${escapeControls(name)}" in ${escapeControls(file)} to be a boolean`
      );
    }

    if (isDefault !== undefined && typeof isDefault !== 'boolean') {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected default for "${escapeControls(name)}" in ${escapeControls(file)} to be a boolean`
      );
    }

    const aliases = typeof alias === 'string' ? [alias] : alias;
    if (
      aliases !== undefined &&
      (!Array.isArray(aliases) || aliases.some((each) => typeof each !== 'string'))
    ) {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMANDS_MANIFEST_INVALID',
        `Expected alias for "${escapeControls(name)}" in ${escapeControls(file)} to be a string or list of strings`
      );
    }

    // an alias is a name typed on the command line, so it is held to the whole of what
    // a route's name is held to, by the same function (SIG-679): a manifest dropped
    // into an installed app's commands directory is no more the app's own than a file
    // dropped there (SIG-673). A leading `!` or `@` is one of the rules, so it is one
    // refusal and not two. Refused here rather than by the placeholder this becomes,
    // which would refuse some of it too but naming no file, and after a build on every
    // start of the built app rather than in the build, the one place it can be fixed
    for (const each of (aliases ?? []) as string[]) {
      const message = invalidAlias(
        each,
        `for "${escapeControls(name)}" in ${escapeControls(file)}`
      );
      if (message !== undefined) {
        throw diagnostic(Error, 'SIGIL_COMMAND_NAME_INVALID', message);
      }
    }

    // two siblings both default is refused by the registry when they are
    // registered; asked here as well so that it is refused naming the file,
    // and whether or not both entries name a route
    if (isDefault === true) {
      if (fallback !== undefined) {
        const [a, b] = [fallback, name].sort(byCodeUnit);
        throw diagnostic(
          Error,
          'SIGIL_DEFAULT_COMMAND_CONFLICT',
          `Only one default command is allowed: "${escapeControls(a)}" and "${escapeControls(b)}" are both default in ${escapeControls(file)}`
        );
      }
      fallback = name;
    }

    parsed.set(name, {
      ...(aliases === undefined ? {} : { alias: [...(aliases as string[])] }),
      ...(isDefault === undefined ? {} : { default: isDefault }),
      ...(desc === undefined ? {} : { desc }),
      ...(feature === undefined ? {} : { feature }),
      ...(hidden === undefined ? {} : { hidden }),
    });
  }

  return { entries: parsed, file, unknown };
}

/**
 * A route with what the directory's `commands.json` says about it applied.
 *
 * `route.desc` first, which is the one precedence rule this has: a package's
 * own manifest is a free read that cannot go stale, so an entry fills only
 * what the walk could not say. Everything else a route has no answer of its
 * own for.
 *
 * @param route - The route.
 * @param entry - What the file says about it.
 * @returns The route, described.
 */
function describeRoute(route: Route, entry: RouteEntry | undefined): Route {
  if (!entry) {
    return route;
  }

  const desc = route.desc ?? entry.desc;

  return {
    ...route,
    ...(entry.alias === undefined ? {} : { alias: entry.alias }),
    ...(entry.default === undefined ? {} : { default: entry.default }),
    ...(desc === undefined ? {} : { desc }),
    ...(entry.feature === undefined ? {} : { feature: entry.feature }),
    ...(entry.hidden === undefined ? {} : { hidden: entry.hidden }),
  };
}

/**
 * What a route name may not hold: control and format characters,
 * less the two joiners.
 *
 * U+200C and U+200D are orthography rather than ornament -- Persian and several
 * Indic scripts cannot spell some words without them -- and they are not what an
 * attack needs: the bidi controls and the invisible spaces are. A joiner that is
 * allowed is still escaped wherever a name is echoed (SIG-662).
 */
const UNSAFE_IN_NAME = /(?![\u200C\u200D])[\p{Cc}\p{Cf}]/u;

/**
 * Whether a spelling holds a control or format character.
 *
 * Asked by {@link routeNameProblem} alone, which a route's name and a
 * `commands.json` alias are both held to (SIG-673, SIG-679).
 *
 * @param spelling - The name or alias.
 * @returns `true` if it holds a control or format character, less the joiners.
 */
function hasUnsafeCharacter(spelling: string): boolean {
  return UNSAFE_IN_NAME.test(spelling);
}

/** Why {@link hasUnsafeCharacter} refuses what it does, finishing a sentence about the name or, after "it", an alias. */
const UNSAFE_REASON =
  'contains a control or format character, which a terminal would act on or draw as something else';

/** What is wrong with a name: the sentence that says so, and which rule it was. */
interface NameProblem {
  kind: 'alias' | 'argument' | 'empty' | 'hide' | 'index' | 'separator' | 'slash' | 'unsafe';
  reason: string;
}

/**
 * Why a name cannot be a route's, or `undefined` when it can.
 *
 * A `commands.json` alias is asked the same question, by this function and not a
 * copy of it: an alias is a name typed on the command line as much as a route's is.
 *
 * A route is named by the file system -- a file's name, a directory's, a
 * package's manifest -- and that name is taken exactly as written. A command
 * name string has syntax, and none of it is a route's to use: whitespace and
 * `,` separate aliases, `@` and `!` prefix one, `<` and `[` open an inline
 * argument. Read as a name string, `my cmd.js` is `my` with an alias of `cmd`,
 * `!secret.js` is a hidden `secret`, and `[id].js` is no name at all. So those
 * are refused rather than reinterpreted, and `commands.json` is where a route
 * is aliased or hidden. A `/` is refused with them because a command name has
 * no use for one and the only place one appears is a package scope, which
 * `unscoped()` has already taken off by then.
 *
 * @param name - The name, scope already removed.
 * @returns The reason, which finishes the sentence "the name ..." or "it ...".
 */
export function routeNameProblem(name: string): string | undefined {
  return nameProblem(name)?.reason;
}

/**
 * The rule itself: what is wrong with a name, and which kind of wrong it is.
 *
 * One definition of the rules, read two ways -- {@link routeNameProblem} for the
 * reason alone, which a route's name is refused with, and {@link invalidAlias}
 * for the reason and the advice that goes with its kind, so the advice sits
 * beside the rule it is advice about and cannot be left behind when a rule is
 * added.
 *
 * @param name - The name, scope already removed.
 * @returns The problem, or `undefined` when the name is one.
 */
function nameProblem(name: string): NameProblem | undefined {
  if (!name) {
    return { kind: 'empty', reason: 'is empty' };
  }

  // a space is what `parseName()` splits at, and the only whitespace that is. A tab or a
  // no-break space is refused too -- not because it separates anything, but because
  // nobody can type it as part of one word, and a name that cannot be typed is not one
  if (name.includes(' ')) {
    return {
      kind: 'separator',
      reason:
        'contains whitespace, which a command name string reads as a separator between aliases',
    };
  }

  if (/\s/.test(name)) {
    return {
      kind: 'separator',
      reason: 'contains whitespace, which cannot be typed reliably as part of one word',
    };
  }

  if (name.includes(',')) {
    return {
      kind: 'separator',
      reason: 'contains a ",", which a command name string reads as a separator between aliases',
    };
  }

  if (name.includes('/')) {
    return { kind: 'slash', reason: 'contains a "/", which no command name has' };
  }

  switch (name[0]) {
    case '<':
    case '[':
      return {
        kind: 'argument',
        reason: `starts with "${name[0]}", which a command name string reads as an argument`,
      };
    case '!':
      return {
        kind: 'hide',
        reason: 'starts with "!", which a command name string reads as hiding the command',
      };
    case '@':
      return {
        kind: 'alias',
        reason: 'starts with "@", which a command name string reads as an alias',
      };
  }

  // last, so a name that is refused for its syntax is still said to be, and a
  // `!` file holding one is still told how to hide a route. A control character
  // is a sequence waiting for something to print it, and a format one draws
  // differently from what it is -- and a route's name is offered back by `Did
  // you mean`, which is where a hostile file name used to reach a terminal
  // (SIG-662). U+2028 and U+2029 are whitespace to `\s` and were refused above
  if (hasUnsafeCharacter(name)) {
    return { kind: 'unsafe', reason: UNSAFE_REASON };
  }

  return undefined;
}

/**
 * The route name a package's manifest gives, with its scope taken off.
 *
 * `@acme/deploy` is the package `deploy` in the scope `acme`, and the scope is
 * where the package is published from rather than what it is called -- so a
 * package that registered as `acme/deploy` was a command nobody could type and
 * help listed under a name with a slash in it.
 *
 * @param name - The manifest's `name`.
 * @returns What follows the scope, or the name as it was when it has none.
 */
export function unscoped(name: string): string {
  return /^@[^/]+\//.test(name) ? name.slice(name.indexOf('/') + 1) : name;
}

/**
 * What a route is called, refused if the name could not be one.
 *
 * Shared by the runtime's walk, a package a declaration points at, and `sigil
 * build`, because a build that registered a name the runtime refuses is an app
 * that works bundled and fails from source.
 *
 * @param name - The name, exactly as the file system or a manifest spells it.
 * @param source - What it came from, for the message: `the file "a b.js" in "dir"`.
 * @returns The name.
 * @throws If it holds a character a command name string would read, naming
 *   `source` and pointing at `commands.json`.
 */
export function assertRouteName(name: string, source: string): string {
  const problem = routeNameProblem(name);
  if (problem !== undefined) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_NAME_INVALID',
      `Cannot route ${source}: the command name "${escapeControls(name)}" ${problem}. ` +
        "A route is named exactly as its file, directory or package is, with none of a name string's " +
        `syntax, so ${advice(name)}`
    );
  }

  return name;
}

/**
 * What to do about a refused name, said once and computing nothing.
 *
 * A `!` or `@` on a file name used to do something -- hide the command, or add
 * an alias -- so the app that wrote one is the app that meets this, and "rename
 * it" is not an answer to somebody who wanted it hidden. The sentence names no
 * replacement on purpose: a computed one was wrong for `!index.js`, offered to
 * rename a file onto one that exists, and was not valid JSON for a name holding
 * a quote.
 *
 * @param name - The refused name.
 * @returns The rest of the sentence, which begins after "so".
 */
function advice(name: string): string {
  if (name[0] === '!') {
    return (
      'to hide a route, name the file without the "!" and add an entry with "hidden": true ' +
      'for that name to a commands.json beside it'
    );
  }

  if (name[0] === '@') {
    return (
      'to alias a route, name the file without the "@" and list the alias in a ' +
      'commands.json beside it'
    );
  }

  return 'rename it; to alias or hide a route, describe it in a commands.json beside it';
}

/** What to do about an alias refused for each rule, which says nothing a reader could not type. */
const ALIAS_ADVICE: Record<NameProblem['kind'], string> = {
  alias: 'An alias is a plain name, so write it without the "@".',
  argument: 'An alias is a plain name and not an argument, so write it without the brackets.',
  empty: 'An alias is a name typed on the command line, so remove it.',
  hide: 'An alias is a plain name, so write it without the "!" -- to hide the command, set "hidden" to true.',
  index: `An alias cannot be "${INDEX_NAME}", so use another spelling.`,
  separator:
    'An alias is one name typed on the command line, so write it without whitespace or a ",", and list each spelling as an entry of its own.',
  slash: 'An alias is one name typed on the command line, which has no "/" in it.',
  unsafe: 'An alias is a name typed on the command line, so write it without the character.',
};

/**
 * Why an alias may not be `index`, which is the one rule an alias has that a name does not.
 *
 * `index` already means a directory's own command, which a directory called it
 * (SIG-1284) and a package named it (SIG-1350) are refused for, and an alias that
 * spelled it would be a third way to the same collision: a second thing called
 * `index` beside the directory's own. It is asked of an alias alone and is not one of
 * {@link nameProblem}'s rules, because `routeNameProblem()` is also what a declared
 * command's and an extension's name are held to, and a declared command may be called
 * `index` -- it is in no routed directory whose own command that would be. Exact, as
 * the two refusals it joins are: `Index` is a different word to a shell and to the
 * registry.
 *
 * @param alias - The alias.
 * @returns The problem, or `undefined` when the alias is not `index`.
 */
function indexAliasProblem(alias: string): NameProblem | undefined {
  return alias === INDEX_NAME
    ? {
        kind: 'index',
        reason: `is "${INDEX_NAME}", which is the name of a directory's own command`,
      }
    : undefined;
}

/**
 * The message for an alias that is not one, or `undefined` when it is.
 *
 * An alias is a name typed on the command line as much as a route's is, so it is
 * held to every rule a route's name is, by the same function and not a copy: the
 * `alias` property of a declaration, the placeholder a `commands.json` entry
 * becomes, and a `commands.json` entry itself all ask this (SIG-679, SIG-688).
 * The advice is chosen by the rule the alias broke and lives beside it, so a new
 * rule has nowhere to be added without its advice and no path of its own to say
 * a different thing. It computes no replacement, for the reason {@link advice}
 * does.
 *
 * @param alias - The alias, as declared.
 * @param where - Where it was declared, finishing "Invalid alias ...": `in the "list" command`.
 *   Escaped by the caller.
 * @returns The message, or `undefined` when the alias is a valid one.
 */
export function invalidAlias(alias: string, where: string): string | undefined {
  const problem = nameProblem(alias) ?? indexAliasProblem(alias);
  if (problem === undefined) {
    return undefined;
  }

  return `Invalid alias "${escapeControls(alias)}" ${where}: it ${problem.reason}. ${ALIAS_ADVICE[problem.kind]}`;
}

/**
 * The command name a package's manifest gives it, or `undefined` when the
 * manifest names nothing.
 *
 * One rule for a package the walk found and a package a declaration pointed
 * at, which is what "a package names itself, wherever it was found" says.
 *
 * @param pkg - The package.
 * @param dir - The package's directory, for the message.
 * @returns The name, scope removed.
 * @throws If the name is one no route may have.
 */
export function packageRouteName(pkg: PackageRoute, dir: string): string | undefined {
  const { name } = pkg;

  // a manifest that says nothing leaves the directory to name it, as it always has
  if (name === undefined) {
    return undefined;
  }

  // `readPackage()` has already refused a name that is not a string, so this is for a
  // `PackageRoute` that did not come from it
  assertManifestName(name, dir);

  return assertRouteName(
    unscoped(name),
    `the package "${escapeControls(dir)}" (its package.json name is "${escapeControls(name)}")`
  );
}

/**
 * Refuses a manifest `name` that is present and is not a string.
 *
 * Node's own reader does, for any entry whose format it reads from the manifest --
 * a `.js` or `.ts` file, and not a `.mjs`, `.cjs` or `.mts` -- and it does so with
 * `null` too, as `ERR_INVALID_PACKAGE_CONFIG`. So the same package ran or failed
 * according to its entry's extension, and a build, which never imports it, baked
 * the one source could not start. Asked of every manifest `readPackage()` reads,
 * before anything is imported and whether or not the module names itself, so that
 * the refusal is sigil's and in sigil's words whatever the extension.
 *
 * @param name - The manifest's `name`, as the JSON held it.
 * @param dir - The package's directory, for the message.
 * @throws If it is anything but absent or a string.
 */
function assertManifestName(name: unknown, dir: string): asserts name is string | undefined {
  if (name !== undefined && typeof name !== 'string') {
    throw diagnostic(
      TypeError,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Cannot route the package "${escapeControls(dir)}": its package.json name is ` +
        `${escapeControls(JSON.stringify(name))}, which is not a string, so remove it to ` +
        'be named by the directory or make it one'
    );
  }
}

/**
 * The route one directory entry is, or `undefined` when it is not one.
 *
 * @param dir - The directory the entry came from.
 * @param entry - The entry.
 * @returns The route.
 */
function entryRoute(dir: string, entry: Dirent): Route | undefined {
  const isDir = isDirectoryEntry(entry, dir);
  const name = routeName(entry, dir, isDir);

  if (!name) {
    return undefined;
  }

  // `index` is the directory's own command rather than one inside it, so a
  // **directory** called `index` has no command to be: its children would be
  // `db index create`, and `index` already means the directory itself. Dropping
  // it quietly lost the whole subtree with no word from `sigil check`, so it is
  // refused the way two routes claiming one name are (SIG-1284)
  if (isDir && name === INDEX_NAME) {
    const path = join(dir, entry.name);
    throw Object.assign(
      diagnostic(
        Error,
        'SIGIL_COMMAND_NAME_INVALID',
        `Cannot route the directory "${escapeControls(path)}": ` +
          `"${INDEX_NAME}" is the name of a directory's own command, so a directory cannot be called it ` +
          'and what is inside would be unreachable. Rename the directory'
      ),
      { [ROUTE_ERROR_PATH]: path }
    );
  }

  // a module called `index` is that directory's command. Where there is no
  // directory command for it to be -- a bare `commands: './commands'`, whose
  // own command is the schema -- it is nothing at all, which is why this is one
  // rule rather than two
  if (name === INDEX_NAME) {
    return undefined;
  }

  const path = join(dir, entry.name);

  if (!isDir) {
    return {
      kind: 'module',
      name: assertRouteName(
        name,
        `the file "${escapeControls(entry.name)}" in "${escapeControls(dir)}"`
      ),
      path,
    };
  }

  // a package is not walked: its `exports` is what says which module is the
  // command, so reading the directory would register its internals as
  // commands. Its manifest is what names and describes it, which is a file
  // read rather than an import -- so the name is known in time to match on and
  // the module still waits for a match
  const pkg = readPackage(path);
  if (pkg) {
    const packageName = packageRouteName(pkg, path);

    // the same refusal as a directory called `index`, for the same reason, said
    // about the other way a package gets its name: a manifest of `index` or
    // `@acme/index` registered a command called `index` beside the directory's
    // own (SIG-1350). Asked here, in the walk, and not in `packageRouteName()`:
    // a package a declaration points at is not in a directory whose own command
    // `index` would be
    if (packageName === INDEX_NAME) {
      throw Object.assign(
        diagnostic(
          Error,
          'SIGIL_COMMAND_NAME_INVALID',
          `Cannot route the package "${escapeControls(path)}": its package.json name is ` +
            `"${escapeControls(String(pkg.name))}", and "${INDEX_NAME}" is the name of a directory's own command, ` +
            'so a package cannot be called it. Change or remove the "name" in its package.json'
        ),
        { [ROUTE_ERROR_PATH]: path }
      );
    }

    return {
      desc: pkg.description,
      kind: 'package',
      name: packageName ?? assertRouteName(name, `the package "${escapeControls(path)}"`),
      path: pkg.entryFile,
    };
  }

  return {
    kind: 'directory',
    name: assertRouteName(
      name,
      `the directory "${escapeControls(entry.name)}" in "${escapeControls(dir)}"`
    ),
    path,
  };
}

/**
 * Resolves every route in one directory listing.
 *
 * @param dir - The directory the entries came from.
 * @param entries - Its listing.
 * @param manifest - Its `commands.json`, read from the listing unless the
 *   caller already has it.
 * @returns One route per entry that is one, sorted, names unique, each with
 *   what the `commands.json` says about it.
 */
export function resolveRoutes(
  dir: string,
  entries: Dirent[],
  manifest: RouteManifest | undefined = readRouteManifest(dir, entries)
): readonly Route[] {
  const claimed = new Map<string, string>();
  const routes: Route[] = [];

  // sorted, because `readdir` order is the file system's, and a registry whose
  // order depends on that is the thing `CommandRegistry.add()` already sorts
  // names to avoid reporting. By code unit, because a sort that reads the
  // process locale is the same defect one step along: `localeCompare` puts
  // `ä.js` before `z.js` under `de` and after it under `sv`, so one tree could
  // register in two orders on two machines
  for (const entry of [...entries].sort((a, b) => byCodeUnit(a.name, b.name))) {
    const route = entryRoute(dir, entry);
    if (!route) {
      continue;
    }

    // asked of the route rather than of the entry, because a package renames
    // itself: a `pkg/` whose `package.json` says `foo` collides with a `foo.js`
    // beside it, and the directory name would not have seen it
    const previous = claimed.get(route.name);
    if (previous !== undefined) {
      // silently keeping one of them would keep whichever `readdir` handed
      // over second, which is the file system's order deciding which command
      // an app has
      throw diagnostic(
        Error,
        'SIGIL_COMMAND_NAME_TAKEN',
        `Two entries in "${escapeControls(dir)}" both declare a "${escapeControls(route.name)}" command: ` +
          `"${escapeControls(previous)}" and "${escapeControls(entry.name)}"`
      );
    }
    claimed.set(route.name, entry.name);

    // keyed by the route's name rather than the entry's, for the reason the
    // collision is: a package names itself, and `pkg` is then not a command
    routes.push(describeRoute(route, manifest?.entries.get(route.name)));
  }

  return routes;
}

/**
 * Reads one level of a command directory.
 *
 * One level and not the tree, because that is the deferral the runtime walk is
 * built on -- `mycli db migrate up` reads `commands/`, `commands/db/` and
 * `commands/db/migrate/` and nothing else. A caller that wants the whole tree,
 * which is the build, recurses on the `directory` routes itself and pays for
 * exactly what it asked for.
 *
 * @param dir - The directory.
 * @returns Its routes, its own `index` module and its `commands.json`, or
 *   `undefined` when the path is not a directory at all.
 */
export function readRoutes(dir: string): DirectoryRoutes | undefined {
  const entries = readDirectory(dir);
  if (!entries) {
    return undefined;
  }

  const manifest = readRouteManifest(dir, entries);
  const routes = resolveRoutes(dir, entries, manifest);
  const named = new Set(routes.map((route) => route.name));

  return {
    index: indexEntry(dir, entries),
    ...(manifest ? { manifest } : {}),
    routes,
    stale: manifest ? [...manifest.entries.keys()].filter((name) => !named.has(name)) : [],
  };
}
