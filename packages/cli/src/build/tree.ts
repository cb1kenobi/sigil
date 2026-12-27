/**
 * The command tree, resolved ahead of time.
 *
 * The runtime reads one level of `commands/` when argv names it, which is what
 * keeps a sixty-command tree to one `readdir` per level and one `import`. The
 * build reads every level once, because it is about to compile all of them --
 * and what it produces is that same tree as a schema literal, so a built app
 * reads no directories and stats nothing.
 *
 * ## The two walks share their rules and nothing else
 *
 * Every decision about what is in a directory comes from `readRoutes()` in
 * `@ttylabs/sigil/internal/routes`: the names, the extensions, the `.` and `_` prefixes,
 * the `index` module that is the directory itself, the package that renames
 * itself, and the collision between two routes claiming one name. This file
 * decides none of them. That is the whole point -- an app that routed
 * differently bundled and unbundled would be the one divergence a user cannot
 * debug, since both halves would be behaving exactly as designed.
 *
 * What this adds is the half the runtime has no answer for: a command's `desc`
 * and `hidden` live *inside* its module, and the runtime cannot know them
 * without importing it. See `extract.ts`.
 *
 * ## A `commands.json` is read the runtime's way and baked
 *
 * A routed directory's `commands.json` describes and aliases its commands
 * without loading a module, and `readRoutes()` is what reads it -- so each
 * route arrives here with its `desc`, `hidden`, `alias` and `default` already
 * applied, by the same function the runtime walk applies them with. This bakes
 * them into the tree, which is what makes an alias or a default route the same
 * from source and after a build. An entry's `desc` wins over the one lifted out
 * of the module, which is the placeholder rule (what help shows before the
 * module loads); a route with no entry, or an entry with no `desc`, keeps the
 * lift. What the runtime ignores -- an entry naming no route, a property it
 * does not know -- is a warning here, because a stale alias is a spelling that
 * does not route and must not be silent.
 *
 * ## Eager here, lazy in what it emits
 *
 * Reading everything is what a compiler does; making the *output* read
 * everything would throw away the deferral. So each command becomes a `load`
 * -- a function that imports its module -- and the tree itself is data. A
 * built `mycli --help` walks a literal and imports nothing.
 */

import { constInit, constString, importedAs, sealedResolver, spellingIn } from './bindings.ts';
import type { Diagnostic } from './diagnostic.ts';
import { defaultObject, factsOf, type CommandFacts, type RoutedBy } from './extract.ts';
import {
  flatten,
  isUndefined,
  lastPlain,
  literalBoolean,
  literalString,
  literalType,
  objectLiteral,
  propertyKey,
  unwrapShallow,
} from './literals.ts';
import { mayWriteTo } from './main-settings.ts';
import { locate, parseModule, type ParsedModule } from './parse-module.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import {
  type DirectoryRoutes,
  MANIFEST_FILES,
  parseName,
  PASSTHROUGH_CONFLICTS,
  passthroughConflictMessage,
  readPackage,
  readRoutes,
  type Route,
  type RouteKind,
} from '@ttylabs/sigil/internal/routes';
import { readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve as resolvePath } from 'node:path';
import type { Expression, ObjectExpression } from 'oxc-parser';

/**
 * What a command came from: one of the three route kinds, or a schema that
 * wrote it out.
 *
 * `inline` is the build's rather than the runtime's, which is why it widens
 * `RouteKind` here instead of joining it: a walk can only produce the three,
 * and only an entry's own schema produces the fourth.
 */
export type CommandKind = RouteKind | 'inline';

/** What one key of a command map may hold. */
interface Member {
  /** Whether the key is there whatever the conditions come to. */
  readonly certain: boolean;
  readonly values: ReadonlySet<Expression>;
}

/** One command in a resolved tree. */
export interface ResolvedCommand {
  /**
   * The extra spellings its placeholder declared with the `alias` property, or
   * that the `commands.json` beside a walked route gives it.
   *
   * Never a module's own: that is not known until it loads, and baking it would
   * route a spelling the source does not -- see `placeholderRouting()` in
   * `discover.ts`. The one exception is a package a schema key points at, whose
   * module the runtime imports when the schema is built, so its own `alias` is
   * the placeholder's -- see `keyedPackage()` there.
   */
  readonly alias?: readonly string[];
  /** Its subcommands, resolved the same way, sorted as the routes were. */
  readonly commands: readonly ResolvedCommand[];
  /**
   * Whether it is the command that runs when argv named none, as its
   * placeholder or its `commands.json` entry declared. Routing, for the reason
   * `alias` is.
   */
  readonly default?: boolean;
  /**
   * What it does: from its `commands.json` entry, from its package's manifest,
   * or lifted from its module.
   */
  readonly desc?: string;
  /**
   * The feature that gates it, as its placeholder or its `commands.json` entry
   * declared, and never its module's: the runtime reads a gate where the command
   * is registered, before anything is loaded, so a built app's tree has to carry
   * it for a gated command to be absent from help until then. Recorded, and settled
   * only when `sigil build` was told to (SIG-1367): which features are on is otherwise for the
   * app that runs.
   */
  readonly feature?: string;
  /**
   * Whether `desc` is a catalog key rather than the description itself. Never
   * set for a package, whose description is prose out of a manifest.
   */
  readonly descTranslated?: boolean;
  /** Whether it is hidden, from its `commands.json` entry or its module. */
  readonly hidden?: boolean;
  /**
   * Which of the three things the route behind it was, or `inline` for one a
   * schema wrote out rather than a walk discovered.
   */
  readonly kind: CommandKind;
  /**
   * Whether its module is the one its placeholder's `load` imports, which has no file for a
   * relative path to be beside, and not one its `path` or a walk named (SIG-1033).
   */
  readonly loaded?: boolean;
  /**
   * The module that *is* this command, if any.
   *
   * Absent for a directory with no `index` module, which is a namespace: it
   * matches, it lists what is under it, and it has nothing to run. That is the
   * runtime's rule and the generated tree keeps it -- a namespace emits no
   * `load`, so nothing is ever imported for it.
   */
  readonly module?: string;
  /** What the user types. */
  readonly name: string;
  /**
   * Whether it claims the rest of argv (SIG-991), as its placeholder declared.
   *
   * A placeholder's own and never a module's: the module is bundled and its
   * `passthrough` is read when it loads, where the placeholder's is the only
   * declaration a built app has and is merged over a module that left it
   * `undefined`. A routed or walked command has no placeholder to write it on.
   */
  readonly passthrough?: boolean;
}

/** A whole tree, and everything reading it turned up. */
export interface ResolvedTree {
  /** The root's commands. */
  readonly commands: readonly ResolvedCommand[];
  /** Everything worth telling the author, in the order it was found. */
  readonly diagnostics: readonly Diagnostic[];
}

/** How to resolve a tree. */
export interface ResolveOptions {
  /**
   * Whether to read each module's source for its `desc` and `hidden`.
   *
   * On by default, since it is the reason this exists. Off is for a caller
   * that only wants the shape -- listing the tree, say -- and would rather not
   * parse sixty files to get it.
   */
  readonly facts?: boolean;
}

/**
 * Resolves a directory of commands into a tree.
 *
 * @param dir - The directory, which is what `commands: './commands'` names.
 * @param options - Whether to read the modules.
 * @returns The tree, and every diagnostic reading it produced.
 * @throws If `dir` is not a directory, or if two routes in it claim one name.
 *   Both are the runtime's errors, raised by the rules this shares with it.
 */
export function resolveCommandTree(dir: string, options: ResolveOptions = {}): ResolvedTree {
  // asked first, because the runtime asks first: an unnamed path that is a
  // package is *one* command rather than a directory of them, and a `commands/`
  // holding nothing but `{ "type": "module" }` -- which is how a package forces
  // ESM on a directory -- is one. Left unasked, this walked the routes inside
  // and emitted a tree where the runtime emits a single command, which is the
  // divergence everything here exists to prevent
  if (readPackage(dir)) {
    throw new CLIError(
      `Cannot resolve "${escapeControls(dir)}" at build time: its package.json makes it a package rather ` +
        'than a directory of commands, and the runtime names such a package from the module ' +
        'it imports -- which the build cannot read without running it. Declare it under a ' +
        'key to make it one named command, or remove the manifest to have its routes ' +
        'become sibling commands.'
    );
  }

  const diagnostics: Diagnostic[] = [];
  const commands = level(dir, diagnostics, options.facts ?? true);

  return { commands, diagnostics };
}

/**
 * Resolves one directory's routes.
 *
 * @param dir - The directory.
 * @param diagnostics - Where to report.
 * @param facts - Whether to read modules.
 * @returns One command per route.
 */
function level(dir: string, diagnostics: Diagnostic[], facts: boolean): ResolvedCommand[] {
  const found = readRoutes(dir);
  if (!found) {
    throw new CLIError(`Command directory not found: ${escapeControls(dir)}`);
  }

  warnManifest(found, diagnostics);

  // the root's own `index` is deliberately not read: a bare
  // `commands: './commands'` has no directory command for an index to *be* --
  // its own command is the schema -- which is the rule the runtime's walk
  // already follows. A subdirectory's index is a different thing, and
  // `resolve()` below is where it becomes that subdirectory's command
  return found.routes.map((route) => resolve(route, manifestName(found), diagnostics, facts));
}

/**
 * The name a level's routes are described under: its `commands.json` or
 * `commands.jsonc` if it has one, and the first spelling if it has neither --
 * which is the one a warning tells an author to create.
 *
 * @param found - The level.
 * @returns The file's name, without its directory.
 */
function manifestName(found: DirectoryRoutes): string {
  return found.manifest ? basename(found.manifest.file) : MANIFEST_FILES[0];
}

/**
 * Warns about what a level's `commands.json` says that the runtime ignores.
 *
 * Two things, and both are ignored rather than refused because an app with
 * either runs exactly as it would without it: an entry naming no route, which
 * describes nothing because the walk decides what exists, and a property that
 * is none of the four an entry takes. Either is very often a spelling that
 * does not route -- a renamed file's old entry, an `"aliases"` -- and that is
 * the one thing that must not be silent.
 *
 * @param found - The level.
 * @param diagnostics - Where to report.
 */
function warnManifest(found: DirectoryRoutes, diagnostics: Diagnostic[]): void {
  const { manifest, stale } = found;
  if (!manifest) {
    return;
  }

  for (const name of stale) {
    const alias = manifest.entries.get(name)?.alias ?? [];
    diagnostics.push({
      file: manifest.file,
      message:
        `"${escapeControls(name)}" names no command in this directory, so its entry is ignored` +
        (alias.length
          ? ` and ${alias.map((spelling) => `"${escapeControls(spelling)}"`).join(', ')} does not route`
          : '') +
        `; key it by a file or subdirectory name here, without the extension, or remove it`,
      severity: 'warning',
    });
  }

  for (const { name, property } of manifest.unknown) {
    diagnostics.push({
      file: manifest.file,
      message: `"${escapeControls(property)}" on "${escapeControls(name)}" is not something an entry takes, so it is ignored; an entry takes "desc", "hidden", "alias", "default" and "feature"`,
      severity: 'warning',
    });
  }
}

/**
 * What a route's `commands.json` entry says, over what its module says.
 *
 * The entry's `desc` wins over the lifted one, because it is what the
 * placeholder declares and so what help shows before the module loads -- and
 * a lifted `descTranslated` goes with the lifted `desc`, since an entry's is
 * prose. `hidden` the same way. `alias` and `default` are the entry's alone: a
 * module's are not read, since they do not route.
 *
 * @param route - The route, with its entry already applied by `readRoutes()`.
 * @param facts - What its module says.
 * @returns The command's facts.
 */
function described(
  route: Route,
  facts: CommandFacts
): CommandFacts & { alias?: readonly string[]; default?: boolean; feature?: string } {
  const hidden = route.hidden ?? facts.hidden;
  const desc =
    route.desc !== undefined
      ? { desc: route.desc }
      : facts.desc !== undefined
        ? { desc: facts.desc, ...(facts.descTranslated ? { descTranslated: true } : {}) }
        : {};

  return {
    ...(route.alias?.length ? { alias: route.alias } : {}),
    ...(route.default !== undefined ? { default: route.default } : {}),
    ...(route.feature !== undefined ? { feature: route.feature } : {}),
    ...desc,
    ...(hidden !== undefined ? { hidden } : {}),
  };
}

/**
 * How a walked route is reached, for the warning about what its module
 * declares that cannot route.
 *
 * @param route - The route.
 * @param file - The `commands.json` its level is described in.
 * @param index - Whether the module is the route's directory's `index`.
 * @returns How it is reached.
 */
function walkedBy(route: Route, file: string, index: boolean): RoutedBy {
  return {
    default: route.default === true,
    gated: route.feature,
    index,
    manifest: { file, key: route.name },
    name: [route.name, ...(route.alias ?? [])].join(', '),
  };
}

/**
 * Resolves one route into the command it is, recursing where it is a
 * directory.
 *
 * @param route - The route.
 * @param diagnostics - Where to report.
 * @param facts - Whether to read modules.
 * @returns The command.
 */
function resolve(
  route: Route,
  file: string,
  diagnostics: Diagnostic[],
  facts: boolean
): ResolvedCommand {
  if (route.kind === 'directory') {
    return resolveDirectory(route, () => walkedBy(route, file, true), diagnostics, facts);
  }

  // a package describes itself in its `package.json`, and that is the
  // description the runtime uses -- so this takes the same one rather than
  // reading its entry module. Reading it would mean reading somebody's
  // compiled output for a `desc` that is very likely computed there, to answer
  // a question its manifest has already answered
  //
  // `route.desc` is the manifest's, or the `commands.json` entry's where the
  // manifest has none -- `readRoutes()` settled which
  if (route.kind === 'package') {
    if (facts) {
      readPackageEntry(route.path, route.name, diagnostics);
    }
    return {
      commands: [],
      ...described(route, {}),
      kind: route.kind,
      module: route.path,
      name: route.name,
    };
  }

  return {
    commands: [],
    ...described(
      route,
      read(route.path, walkedBy(route, file, false), diagnostics, facts, route.desc !== undefined, {
        name: route.name,
      })
    ),
    kind: route.kind,
    module: route.path,
    name: route.name,
  };
}

/**
 * Resolves a directory route into the one command it is: its routes are its
 * subcommands and its `index` module, if it has one, is the command.
 *
 * Asked by the walk, and by a schema key whose string value is a directory
 * (`commands: { db: './commands/db' }`, SIG-1487), which the runtime walks
 * the same way.
 *
 * @param route - The directory.
 * @param routedBy - How its `index` module is reached, asked with the module.
 * @param diagnostics - Where to report.
 * @param facts - Whether to read modules.
 * @param describedByCaller - Whether what named the directory already says what help
 *   shows, as an object with a `path` and a `desc` does.
 * @param beside - What such an object declares that its `index` module is merged with.
 * @returns The command.
 * @throws If it is not a directory, or two routes in it claim one name.
 */
export function resolveDirectory(
  route: Route,
  routedBy: (index: string) => RoutedBy | undefined,
  diagnostics: Diagnostic[],
  facts = true,
  describedByCaller = false,
  beside: Placeholder = {}
): ResolvedCommand {
  // read once and used twice, for its routes and for its index: reading it
  // again per half is the cost the runtime's own walk is careful to pay only
  // once, in the comment that says both halves come from one `readdir`
  const inside = readRoutes(route.path);
  if (!inside) {
    throw new CLIError(`Command directory not found: ${escapeControls(route.path)}`);
  }

  warnManifest(inside, diagnostics);
  // a key's name string may carry aliases, and a message says the name, as the runtime does
  const { name } = parseName(route.name);
  // the directory is described in its *parent's* file, under its own name --
  // its own file describes what is inside it
  return {
    commands: inside.routes.map((child) =>
      resolve(child, manifestName(inside), diagnostics, facts)
    ),
    ...described(
      route,
      inside.index
        ? read(
            inside.index,
            routedBy(inside.index),
            diagnostics,
            facts,
            describedByCaller || route.desc !== undefined,
            {
              name,
              walked: new Set(
                inside.routes.filter((child) => child.kind === 'module').map((child) => child.path)
              ),
              // a `passthrough` beside routes is said by the caller, of the
              // object that declares it
              beside: {
                declares: new Set([
                  ...(beside.declares ?? []),
                  ...(inside.routes.length ? (['commands'] as const) : []),
                ]),
                passthrough: inside.routes.length ? undefined : beside.passthrough,
                refused: beside.refused,
              },
            }
          )
        : {}
    ),
    kind: route.kind,
    module: inside.index,
    name: route.name,
  };
}

/**
 * Refuses a relative path that a command module gives in its `commands`
 * (SIG-1488, SIG-1512).
 *
 * From source it is relative to the module. A bundle has no such file, so the
 * built app failed on the command it names, and, for a directory's `index`, on
 * every subcommand of the directory where it is a path to a directory of them.
 * One spelling does work built and is left alone: a string of an `index`
 * module's `commands`, alone or in a list, naming a module the walk already
 * found, which the runtime skips (SIG-1460). Only what is written literally is
 * judged an error, what a `const` of the same module holds included, a string, a
 * map or a list (SIG-1529). A path the module computes, and a `commands` or a
 * spread into one that cannot be followed, is not read, and is a warning
 * (SIG-1515): it works built only where it is absolute and the file is there.
 *
 * Asked of every module the runtime reads from a file. One a `load` imports is
 * not one: from source a path in it is read from the working directory, as in a
 * built app.
 *
 * @param parsed - The module.
 * @param object - Its default-exported command.
 * @param name - The command, for the message.
 * @param diagnostics - Where to report.
 * @param module - What kind of module it is, for the advice: a directory's
 *   `index`, with the modules the walk found beside it, or a package's entry,
 *   whose directory is never walked.
 */
export function refuseRelativePaths(
  parsed: ParsedModule,
  object: ObjectExpression,
  name: string,
  diagnostics: Diagnostic[],
  module: { readonly walked?: ReadonlySet<string>; readonly isPackage?: boolean } = {}
): void {
  const { walked, isPackage } = module;
  const said = new Set<Expression>();
  const say = (at: Expression, message: string, severity: Diagnostic['severity']) => {
    if (!said.has(at)) {
      said.add(at);
      diagnostics.push({ ...locate(parsed, at.start), message, severity });
    }
  };
  const resolver = sealedResolver(parsed);
  const stringOf = (value: Expression) => {
    const node = unwrapShallow(value);
    return node.type === 'Identifier' ? constString(parsed, node.name) : literalString(node);
  };
  const refuse = (at: Expression, key: 'commands' | 'path') => {
    const path = stringOf(at);
    if (path === undefined && computesPath(parsed, at, key)) {
      computed(at, key);
    }
    if (path !== undefined && !isAbsolute(path)) {
      // a package is never walked, so only a `load` can stand in for its path
      const move = isPackage
        ? ''
        : walked
          ? ', or move the module into the directory so that it is walked'
          : ', or make the command a directory with this module as its index and the other module beside it, so that it is walked';
      say(
        at,
        `the "${escapeControls(name)}" command's ${walked ? 'index module' : 'module'} gives "${key}" the path "${escapeControls(path)}", which is relative to the module, so a built app has no file for it to name; declare the command there with a "load" that imports its module${move}, and remove the path`,
        'error'
      );
    }
  };

  // whether a value may be a map or a list, which can be given more than it was
  // declared with
  const mayHoldMore = (node: Expression): boolean => {
    const bare = unwrapShallow(node);
    if (bare.type === 'ConditionalExpression') {
      return mayHoldMore(bare.consequent) || mayHoldMore(bare.alternate);
    }
    if (bare.type === 'LogicalExpression') {
      return mayHoldMore(bare.left as Expression) || mayHoldMore(bare.right);
    }
    return (
      bare.type === 'Identifier' ||
      bare.type === 'ArrayExpression' ||
      objectLiteral(bare) !== undefined
    );
  };

  // the names a value that was said to be written to is another name for, each of
  // which the same write may reach, so that it is said once and where it is used
  const covered = new Set<string>();
  const cover = (node: Expression): void => {
    const bare = unwrapShallow(node);
    if (bare.type === 'ConditionalExpression') {
      cover(bare.consequent);
      cover(bare.alternate);
    } else if (bare.type === 'LogicalExpression') {
      cover(bare.left as Expression);
      cover(bare.right);
    } else if (bare.type === 'Identifier' && !covered.has(bare.name)) {
      covered.add(bare.name);
      const init = constInit(parsed, bare.name);
      if (init) {
        cover(init);
      }
    }
  };

  // a value held in a `const` of the module is read as one written where it is
  // used (SIG-1529). One the module may also write to may hold more than it was
  // declared with, which is said
  const held = (value: Expression, holds?: 'commands', seen = new Set<string>()): Expression => {
    const node = unwrapShallow(value);
    if (node.type !== 'Identifier' || seen.has(node.name)) {
      return value;
    }
    const init = constInit(parsed, node.name);
    const inner = init && unwrapShallow(init);
    if (
      !inner ||
      (inner.type !== 'ArrayExpression' &&
        inner.type !== 'Identifier' &&
        inner.type !== 'ConditionalExpression' &&
        inner.type !== 'LogicalExpression' &&
        !objectLiteral(inner))
    ) {
      return value;
    }
    // a string cannot be written to, whatever it is handed to
    if (holds && !covered.has(node.name) && mayHoldMore(inner) && mayWriteTo(parsed, node.name)) {
      computed(node, 'commands');
      cover(inner);
    }
    return held(init, holds, seen.add(node.name));
  };
  const computed = (at: Expression, key: 'commands' | 'path') => {
    say(
      at,
      `the "${escapeControls(name)}" command's ${walked ? 'index module' : 'module'} computes a path in "${key}", which the build cannot read; from source a relative one is relative to the module, and a built app has no file there, so the command works built only if the path is absolute and the file is where the app runs; declare the command with a "load" that imports its module to be sure`,
      'warning'
    );
  };

  // the commands, maps and lists being read, so that one that holds itself ends
  const open = new Set<object>();
  const command = (declared: ObjectExpression) => {
    if (open.has(declared)) {
      return;
    }
    open.add(declared);
    const path = lastPlain(declared, 'path', resolver);
    if (path) {
      refuse(path.value as Expression, 'path');
    }
    commands(declared, false);
    open.delete(declared);
  };
  // hands each value a condition or a fallback may come to to `each`, and says
  // whether `value` is one: `some` where it may also come to what is not handed
  // over, the left of `&&`, and `every` where it may not
  const branches = (
    value: Expression,
    each: (leaf: Expression) => void
  ): 'every' | 'some' | undefined => {
    const branching = (node: Expression) =>
      node.type === 'ConditionalExpression' || node.type === 'LogicalExpression';
    if (!branching(unwrapShallow(held(value, 'commands')))) {
      return undefined;
    }
    let all = true;
    // each condition once, since a `const` may name itself, and one that names
    // another in both branches doubles at every level
    const visited = new Set<Expression>();
    const visit = (leaf: Expression): void => {
      const node = unwrapShallow(held(leaf, 'commands'));
      if (!branching(node)) {
        each(leaf);
      } else if (!visited.has(node)) {
        visited.add(node);
        if (node.type === 'ConditionalExpression') {
          visit(node.consequent);
          visit(node.alternate);
        } else if (node.type === 'LogicalExpression') {
          // the left of `&&` is what decides, and brings nothing, so it is not read
          if (node.operator === '&&') {
            all = false;
            visit(node.right);
            return;
          }
          visit(node.left as Expression);
          // a literal object or list is never passed over by `||` or `??`
          const left = unwrapShallow(held(node.left as Expression, 'commands'));
          if (left.type !== 'ArrayExpression' && !objectLiteral(left)) {
            visit(node.right);
          }
        }
      }
    };
    visit(value);
    return all ? 'every' : 'some';
  };
  const entry = (value: Expression, listed: boolean) => {
    if (branches(value, (leaf) => entry(leaf, listed))) {
      return;
    }

    const declared = objectLiteral(held(value, 'commands'));
    if (declared) {
      command(declared);
      return;
    }

    const path = stringOf(value);
    if (listed && path !== undefined && walked?.has(resolvePath(dirname(parsed.file), path))) {
      return;
    }
    refuse(value, 'commands');
  };
  // what a spread or a whole `commands` brings, through a condition's branches:
  // each value it can be is handed to `read`, and anything it cannot read is
  // said. Says whether one of them is certain to be brought, whichever it is
  const spread = (value: Expression, read: (literal: Expression) => boolean): boolean => {
    let certain = true;
    const picked = branches(value, (leaf) => {
      certain = spread(leaf, read) && certain;
    });
    if (picked) {
      return certain && picked === 'every';
    }
    const node = unwrapShallow(held(value, 'commands'));
    if (isUndefined(node) || ['boolean', 'null'].includes(literalType(node) ?? '')) {
      return false;
    }
    const known = read(node);
    if (!known) {
      computed(value, 'commands');
    }
    return known;
  };
  const list = (node: Extract<Expression, { type: 'ArrayExpression' }>, listed: boolean): void => {
    if (open.has(node)) {
      return;
    }
    open.add(node);
    for (const element of node.elements) {
      if (element?.type === 'SpreadElement') {
        spread(element.argument, (literal) => {
          if (literal.type !== 'ArrayExpression') {
            return false;
          }
          list(literal, listed);
          return true;
        });
      } else if (element) {
        entry(element, listed);
      }
    }
    open.delete(node);
  };
  // the values each key of a map may come to hold, a spread's among them. The
  // last one that is certain to be there is the only one, while one a condition
  // may or may not bring stands beside what it would replace. One every branch
  // brings is certain, though which value it has is not
  const members = (map: ObjectExpression): Map<string | object, Member> => {
    const found = new Map<string | object, Member>();
    if (open.has(map)) {
      return found;
    }
    open.add(map);
    const add = (key: string | object, values: Iterable<Expression>, certain: boolean) => {
      const before = certain ? undefined : found.get(key);
      found.set(key, {
        certain: certain || (before?.certain ?? false),
        values: new Set([...(before?.values ?? []), ...values]),
      });
    };
    for (const member of flatten(map, resolver)) {
      if (member.type !== 'SpreadElement') {
        add(propertyKey(member) ?? member, [member.value as Expression], true);
        continue;
      }
      const maps: Map<string | object, Member>[] = [];
      const brought = spread(member.argument, (literal) => {
        const inner = objectLiteral(literal);
        if (inner) {
          maps.push(members(inner));
        }
        return inner !== undefined;
      });
      for (const key of new Set(maps.flatMap((inner) => [...inner.keys()]))) {
        add(
          key,
          maps.flatMap((inner) => [...(inner.get(key)?.values ?? [])]),
          brought && maps.every((inner) => inner.get(key)?.certain)
        );
      }
    }
    open.delete(map);
    return found;
  };
  // `listed` is whether a string here is one the walk's own commands stand beside
  const commands = (declared: ObjectExpression, listed: boolean) => {
    const property = lastPlain(declared, 'commands', resolver);
    if (!property) {
      return;
    }

    // `false` is what `spread()` answers for a map or a list this cannot follow,
    // which may hold any path
    spread(property.value as Expression, (value) => {
      const map = objectLiteral(value);
      if (map) {
        const found = members(map);
        found.delete('__proto__');
        for (const { values } of found.values()) {
          for (const each of values) {
            entry(each, false);
          }
        }
      } else if (value.type === 'ArrayExpression') {
        list(value, listed);
      } else if (
        stringOf(value) !== undefined ||
        literalType(value) !== undefined ||
        computesPath(parsed, value, 'commands')
      ) {
        entry(value, listed);
      } else {
        return false;
      }
      return true;
    });
  };

  commands(object, true);
}

/** The functions of `node:path` that are taken to return a path. */
const PATH_CALLS: ReadonlySet<string> = new Set(['join', 'normalize', 'relative', 'resolve']);

const NODE_PATH = /^(node:)?path(\/(posix|win32))?$/;
const NODE_URL = /^(node:)?url$/;

/** The methods that return a path where they are called on a string or a list. */
const STRING_CALLS: ReadonlySet<string> = new Set(['concat', 'join', 'replace']);

/**
 * Whether a value the build could not read as a string is one that makes a
 * path. A `path` is one however it is written. A `commands` entry may also be a
 * command, so only what is visibly a string counts: an identifier that is
 * imported, or a call to something else, may well be a command.
 *
 * @param parsed - The module.
 * @param node - The value.
 * @param key - What it was written under.
 * @param seen - The `const`s already followed.
 * @returns Whether it computes a path.
 */
function computesPath(
  parsed: ParsedModule,
  node: Expression,
  key: 'commands' | 'path',
  seen: Set<string> = new Set()
): boolean {
  const value = unwrapShallow(node);
  if (isUndefined(value)) {
    return false;
  }

  const type = literalType(value);
  if (type !== undefined && type !== 'string') {
    // `a + b` has no literal type, and anything that has one is not a path
    return false;
  }

  const computes = (child: Expression) =>
    literalString(child) !== undefined || computesPath(parsed, child, key, seen);
  switch (value.type) {
    case 'TemplateLiteral':
      return true;
    case 'BinaryExpression':
      return value.operator === '+';
    case 'ConditionalExpression':
      return computes(value.consequent) || computes(value.alternate);
    case 'LogicalExpression':
      return computes(value.left as Expression) || computes(value.right);
    case 'Identifier': {
      const init = seen.has(value.name) ? undefined : constInit(parsed, value.name);
      seen.add(value.name);
      return init ? computes(init) : key === 'path';
    }
    case 'CallExpression': {
      const { callee } = value;
      if (key === 'path') {
        return true;
      }
      // a function of the app's own may be called `join` or `resolve` and return
      // a command, so which module it was imported from decides
      if (callee.type === 'Identifier') {
        const imported = importedAs(parsed, callee.name);
        return (
          callee.name === 'String' ||
          (imported !== undefined &&
            ((NODE_PATH.test(imported.specifier) && PATH_CALLS.has(imported.name)) ||
              (NODE_URL.test(imported.specifier) && imported.name === 'fileURLToPath')))
        );
      }
      if (callee.type !== 'MemberExpression' || callee.property.type !== 'Identifier') {
        return false;
      }
      // a method of these names may as well return a command, `reg.resolve()`
      // and a list's `concat()` among them, so what it is called on decides
      const { name } = callee.property;
      const receiver = callee.object;
      return (
        (receiver.type === 'Identifier' &&
          NODE_PATH.test(importedAs(parsed, receiver.name)?.specifier ?? '') &&
          PATH_CALLS.has(name)) ||
        (STRING_CALLS.has(name) &&
          (name === 'join' ? receiver.type === 'ArrayExpression' : computes(receiver)))
      );
    }
    case 'MemberExpression':
      return (
        key === 'path' ||
        (value.property.type === 'Identifier' && /^(pathname|href)$/.test(value.property.name))
      );
    default:
      return key === 'path';
  }
}

/**
 * Whether a value is one the source shows is not `undefined`, which is what the
 * runtime asks of a `commands` beside `passthrough`. An import or a call may be
 * anything, so it is not.
 *
 * @param parsed - The module.
 * @param node - The value.
 * @param seen - The `const`s already followed.
 * @returns Whether it is declared.
 */
export function declaresValue(
  parsed: ParsedModule,
  node: Expression,
  seen: Set<string> = new Set()
): boolean {
  const value = unwrapShallow(node);
  if (value.type === 'Identifier') {
    const init = seen.has(value.name) ? undefined : constInit(parsed, value.name);
    seen.add(value.name);
    return init !== undefined && declaresValue(parsed, init, seen);
  }
  // `literalType()` names `void 0` too, and `objectLiteral()` would look through
  // a call, which may return anything
  const type = literalType(value);
  return value.type === 'ObjectExpression' || (type !== undefined && type !== 'undefined');
}

/** What an object that names a module declares, which the module is merged over. */
export interface Placeholder {
  /** What it has that `passthrough` is refused beside, its subcommands among them. */
  readonly declares?: ReadonlySet<(typeof PASSTHROUGH_CONFLICTS)[number]>;
  /** Its `passthrough`, which applies where the module declares none. */
  readonly passthrough?: boolean;
  /** Where each key that is refused is recorded, for what else is said of it. */
  readonly refused?: Set<string>;
}

/**
 * Refuses `passthrough` beside `args`, `options`, `commands` or `format`
 * where one of the two is a command module's (SIG-1489, SIG-1516, SIG-1530). Said as the runtime says it, since a built app
 * can only report it as a crash.
 *
 * The runtime merges the module over the object that names it: the module's
 * own keys win where they are not `undefined`, and the object's apply where
 * they are. So where the module passes through and the object has one of these
 * keys, one of the module's that cannot be read changes nothing: `undefined`
 * leaves the object's, and anything else is refused itself. A pair that is the
 * object's own is the caller's to report, since the runtime refuses it before
 * any module is loaded.
 *
 * @param parsed - The module.
 * @param object - Its default-exported command.
 * @param name - The command, for the message.
 * @param diagnostics - Where to report.
 * @param beside - What the object naming it declares.
 */
export function refusePassthroughConflict(
  parsed: ParsedModule,
  object: ObjectExpression,
  name: string,
  diagnostics: Diagnostic[],
  beside: Placeholder = {}
): void {
  const passthrough = spellingIn(parsed, object, 'passthrough', true);
  // `null` is a module whose value cannot be read, which says nothing either way
  const own =
    passthrough.replaced || (!passthrough.declared && passthrough.carrier)
      ? null
      : passthrough.declared
        ? (literalBoolean(passthrough.declared.value) ?? null)
        : undefined;
  if ((own === undefined ? beside.passthrough : own) !== true) {
    return;
  }

  for (const key of PASSTHROUGH_CONFLICTS) {
    const spelling = spellingIn(parsed, object, key);
    const spelled = spelling.replaced ? undefined : spelling.declared;
    // a getter's value is whatever it returns, which may be `undefined`
    const declared =
      spelled?.kind === 'init' && declaresValue(parsed, spelled.value as Expression)
        ? spelled
        : undefined;
    const at =
      own === true && (declared || beside.declares?.has(key)) ? passthrough.declared : declared;
    if (at) {
      beside.refused?.add(key);
      diagnostics.push({
        ...locate(parsed, at.start),
        message: passthroughConflictMessage(key, name),
        severity: 'error',
      });
    }
  }
}

/**
 * Reads a walked package's entry for what a built app cannot run, which is
 * otherwise not read. An entry that does not parse here is left to the bundler,
 * since it is very likely compiled output that nothing else asks this file to
 * read.
 *
 * @param file - The package's entry module.
 * @param name - The command.
 * @param diagnostics - Where to report.
 */
function readPackageEntry(file: string, name: string, diagnostics: Diagnostic[]): void {
  let parsed;
  try {
    parsed = parseModule(file, readFileSync(file, 'utf-8'));
  } catch {
    return;
  }

  const object = defaultObject(parsed, [])?.object;
  if (object) {
    refuseRelativePaths(parsed, object, name, diagnostics, { isPackage: true });
    refusePassthroughConflict(parsed, object, name, diagnostics);
  }
}

/**
 * Reads one module for what it says about itself.
 *
 * @param file - The module.
 * @param routedBy - The name it is routed by: its file's, or its directory's for
 *   an `index`. What a declaration inside the module is compared with, because
 *   that is the one name argv matches before the module is read.
 * @param diagnostics - Where to report.
 * @param facts - Whether to read it at all.
 * @param entryDescribed - Whether its `commands.json` entry already says what
 *   help shows, which answers every diagnostic about what the module's own
 *   `desc` and `hidden` would have shown -- the rule `moduleFacts()` in
 *   `discover.ts` follows for a placeholder with a `desc`. What it declares
 *   that cannot route is said either way.
 * @param command - The command, for the paths it declares. A directory's
 *   `index` also says what the walk found beside it, and what its
 *   `passthrough` is merged with.
 * @returns Its facts, or nothing when reading is off.
 */
function read(
  file: string,
  routedBy: RoutedBy | undefined,
  diagnostics: Diagnostic[],
  facts: boolean,
  entryDescribed: boolean,
  command: { name: string; walked?: ReadonlySet<string>; beside?: Placeholder }
): CommandFacts {
  if (!facts) {
    return {};
  }

  const parsed = parseModule(file, readFileSync(file, 'utf-8'));
  const extracted = factsOf(parsed, routedBy);

  // an `error` is the module being unusable, which no description answers
  for (const diagnostic of extracted.diagnostics) {
    if (!entryDescribed || diagnostic.severity === 'error') {
      diagnostics.push(diagnostic);
    }
  }
  diagnostics.push(...extracted.routing);

  const { name, walked, beside } = command;
  if (extracted.object) {
    refuseRelativePaths(parsed, extracted.object, name, diagnostics, { walked });
    refusePassthroughConflict(parsed, extracted.object, name, diagnostics, beside);
  }

  return extracted.facts;
}

/**
 * Walks a resolved tree, parents before children.
 *
 * Exported because more than one thing wants to: the generator prints it, a
 * build report counts it, and the bundler is handed every `module` in it.
 *
 * @param commands - Where to start.
 * @returns Each command, with the names above it.
 */
export function* walkTree(
  commands: readonly ResolvedCommand[],
  path: readonly string[] = []
): Generator<{ command: ResolvedCommand; path: readonly string[] }> {
  for (const command of commands) {
    const here = [...path, command.name];
    yield { command, path: here };
    yield* walkTree(command.commands, here);
  }
}
