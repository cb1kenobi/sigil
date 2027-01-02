import { Dirent } from "node:fs";
/**
 * What a description that is neither a string nor a function is refused with.
 *
 * Exported, through `@ttylabs/sigil/internal/routes`, because `sigil build` refuses the
 * same placeholder from source and has to say it in these words (SIG-421).
 *
 * @param what - What is being described, as `resolveDesc()` takes it.
 * @returns The message.
 */
export declare function descTypeMessage(what: string): string;
/**
 * What a description thunk that answers something other than a string is
 * refused with -- a number, or the promise an `async` one always answers.
 *
 * @param what - What is being described, as `resolveDesc()` takes it.
 * @returns The message.
 */
export declare function descReturnMessage(what: string): string;
/** The pieces of a command's name string. */
interface ParsedName {
  /** Every other name argv may reach it by: the `@` and `!` labels, and the bare ones after the first. */
  aliases: string[];
  /** The `<required>` and `[optional]` arguments written inline. */
  args: string[];
  /** Whether a `!` label hides it. */
  hidden: boolean;
  /** The labels help prints, joined: everything but a `!` one. */
  label: string;
  /** What it is called: the first bare label, or the first prefixed one when there is none. */
  name: string;
}
/**
 * Reads a command's name string.
 *
 * @param unparsedName - The name string, as declared.
 * @returns Its pieces.
 * @throws If it names nothing, which is a name string of arguments, separators
 *   and stray prefixes alone.
 */
export declare function parseName(unparsedName: string): ParsedName;
/**
 * What a `hidden` that is not a boolean is refused with.
 *
 * @param name - The name string as declared, which is what the runtime names.
 * @returns The message.
 */
export declare function hiddenTypeMessage(name: string): string;
/**
 * What a `default` that is not a boolean is refused with.
 *
 * @param name - The name string as declared, which is what the runtime names.
 * @returns The message.
 */
export declare function defaultTypeMessage(name: string): string;
/**
 * What a `passthrough` that is not a boolean is refused with.
 *
 * @param name - The name string as declared, which is what the runtime names.
 * @returns The message.
 */
export declare function passthroughTypeMessage(name: string): string;
/** What each thing that cannot sit beside `passthrough` is read as. */
declare const UNREAD_AS: {
  readonly args: "an argument";
  readonly commands: "a subcommand";
  readonly format: "a format request";
  readonly options: "an option";
};
/** The keys `passthrough` is refused beside, in the order they are asked. */
export declare const PASSTHROUGH_CONFLICTS: readonly ["args", "options", "commands", "format"];
/**
 * What `passthrough` beside arguments written into the name is refused with.
 *
 * @param name - The name string as declared.
 * @returns The message.
 */
export declare function passthroughInlineMessage(name: string): string;
/**
 * What `passthrough` beside something the parser would have to read is refused with. Shared
 * with `sigil build`, which says it of a routed directory's `index` module (SIG-1489).
 *
 * @param key - What it was declared beside.
 * @param name - The name string as declared.
 * @returns The message.
 */
export declare function passthroughConflictMessage(key: keyof typeof UNREAD_AS, name: string): string;
/**
 * The basename of the module that declares a directory's own command, as
 * opposed to one of the commands inside it.
 */
export declare const INDEX_NAME = "index";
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
export declare const MANIFEST_FILES: readonly ["commands.json", "commands.jsonc"];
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
  readonly unknown: readonly {
    readonly name: string;
    readonly property: string;
  }[];
}
/** What kind of thing a route is, which is what says how to load it. */
export type RouteKind = "directory" | "module" | "package";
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
export declare function isPrivateRoute(name: string): boolean;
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
export declare function routeErrorPath(error: unknown): string | undefined;
/**
 * Reads a directory, or answers `undefined` for anything that is not one.
 *
 * @param dir - The path to read.
 * @returns Its entries, or `undefined`.
 */
export declare function readDirectory(dir: string): Dirent[] | undefined;
/**
 * Whether a directory entry is itself a directory.
 *
 * @param entry - The entry.
 * @param dir - The directory it came from.
 * @returns Whether to walk it.
 */
export declare function isDirectoryEntry(entry: Dirent, dir: string): boolean;
/**
 * The command name a directory entry routes to.
 *
 * @param entry - The entry.
 * @param dir - The directory it came from.
 * @param isDir - Whether it is a directory, when the caller already asked.
 * @returns The name, or `undefined` when the entry is not a route at all.
 */
export declare function routeName(entry: Dirent, dir: string, isDir?: boolean): string | undefined;
/**
 * The command a module filename names, or `undefined` when it names none.
 *
 * @param filename - The file's own name, or a path ending in it.
 * @returns The name, without the extension.
 */
export declare function moduleName(filename: string): string | undefined;
/**
 * The `index` module in a directory listing, if there is one.
 *
 * @param dir - The directory.
 * @param entries - Its listing.
 * @returns The path to the index module, or `undefined`.
 */
export declare function indexEntry(dir: string, entries: Dirent[]): string | undefined;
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
export declare function readPackage(dir: string): PackageRoute | undefined;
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
export declare function readRouteManifest(dir: string, entries: Dirent[]): RouteManifest | undefined;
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
export declare function routeNameProblem(name: string): string | undefined;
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
export declare function unscoped(name: string): string;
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
export declare function assertRouteName(name: string, source: string): string;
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
export declare function invalidAlias(alias: string, where: string): string | undefined;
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
export declare function packageRouteName(pkg: PackageRoute, dir: string): string | undefined;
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
export declare function resolveRoutes(dir: string, entries: Dirent[], manifest?: RouteManifest | undefined): readonly Route[];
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
export declare function readRoutes(dir: string): DirectoryRoutes | undefined;
export type { ParsedName };