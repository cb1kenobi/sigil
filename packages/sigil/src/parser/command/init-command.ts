import debug from '../../debug/index.js';
import { MOUNT_CHAIN, MOUNTED, mountChains } from '../../extensions/chain.js';
import { gatedOff } from '../../features/slot.js';
import {
  type AnyCommand,
  Command,
  Internal,
  InternalCommand,
  InternalState,
  type MountedExtension,
  Schema,
  type SkippedExtension,
} from '../../types.js';
import { copyDeclaration } from '../../util/copy-declaration.js';
import { diagnostic } from '../../util/diagnostic.js';
import { errorMessage } from '../../util/error-message.js';
import { escapeControls } from '../../util/escape-controls.js';
import { refusedHooks } from '../../util/refused-hooks.js';
import { resolveDesc } from '../../util/resolve-desc.js';
import { ArgumentList } from '../argument/argument-list.js';
import { initArgs } from '../argument/init-args.js';
import { registerFormats } from '../format.js';
import { optionDeclarations } from '../option/option-map.js';
import { OptionRegistry } from '../option/option-registry.js';
import { CommandRegistry } from './command-registry.js';
import {
  defaultTypeMessage,
  hiddenTypeMessage,
  passthroughConflictMessage,
  passthroughTypeMessage,
  ANNOTATIONS,
  annotationConflictMessage,
  annotationTypeMessage,
  type ParsedName,
  parseName,
} from './declaration.js';
import { importModule } from './import-module.js';
import { deferLock, lockCommand, lockCommandNow } from './lock-command.js';
import {
  assertRouteName,
  invalidAlias,
  moduleName,
  packageRouteName,
  readDirectory,
  readPackage,
  readRoutes,
  resolveRoutes,
  type Route,
  routeName,
  routeNameProblem,
} from './routes.js';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { log } = debug('sigil:init-command');

/**
 * What a built app's tree writes on a directory's placeholder, whose `commands` were
 * walked (SIG-1460). `Symbol.for()` because the generated module is text.
 */
const WALKED = Symbol.for('@ttylabs/sigil.walkedCommands');

/**
 * What `loadCommand()` writes on the declaration it merged a directory's walk into:
 * the walked commands, which `addSiblings()` reads.
 */
export const WALKED_SIBLINGS: unique symbol = Symbol('sigil.walkedSiblings');

/** Where a skipped extension is said, because it is the one thing that never fails the app. */
const { log: extensionLog } = debug('sigil:extensions');

/**
 * Names an extension may not take, wherever it is mounted: the three commands the parser
 * adds to every root. They are registered after the tree is built and an app that declares
 * one keeps it, so an extension called `completion` would have *been* the app's `completion`
 * -- and what is mounted is whatever happens to be installed on one machine.
 */
const BUILT_IN_NAMES: ReadonlySet<string> = new Set(['completion', 'help', 'schema']);

/**
 * "-a"
 * "-a, --all"
 * "-a --all"
 * "--no-colors"
 * "--opt <value>"
 * "--opt [value]"
 * "--opt=<value>"
 */
// const optionFormatRE = /^(?:-(\w)(?:[ ,|]+)?)?(?:--(no-)?([^\s=]+))?(?:[\s=]+(.+))?$/;

type CommandsLike = AnyCommand | InternalCommand | Schema;

/**
 * Builds an internal command from a declaration.
 *
 * The declaration is only ever read. The parsed name, the `hidden` flag, the
 * normalized arguments, and the `Internal` state are all written to a new
 * object this library owns, so parsing the same schema twice sees the same
 * schema twice and a frozen declaration parses like any other.
 *
 * @param it - The command or schema declaration.
 * @param entryFile - The module this declaration came from, when lazy loaded.
 * @param baseDir - The directory this declaration's relative paths are
 * relative to, when that is not the directory `entryFile` sits in -- a command
 * declared inline inside a lazily loaded module came from that module's file
 * without being that file.
 * @param carried - Aliases the `alias` property holds that are not the property's
 * own, which are not asked again: the ones a placeholder's name string gave, which
 * `loadCommand()` carries across because the module never saw the string. A name
 * string is not the `alias` property and is not held to its rule (SIG-688). A
 * replacement a hook builds from a loaded command is given the loaded command's
 * own aliases the same way, since a spread of it carries them in `alias`.
 * @param lazy - Whether the command goes into a registry that locks what it hands out --
 * a declared child of one being built, or one the parser adds itself -- so that its
 * derived properties may be locked when something first asks for it rather than now
 * (SIG-1345). Everything is still read and refused here, so a bad declaration throws
 * from the build whether or not argv names it; only `lockDerived()` waits. Not for a
 * command with an `init` hook, which is handed the command the moment it is built.
 * @returns A new internal command.
 */
export async function initCommand(
  it: CommandsLike,
  entryFile?: string,
  baseDir?: string,
  carried?: ReadonlySet<string>,
  lazy = false
): Promise<InternalCommand> {
  if (typeof it === 'object' && Internal in it && it[Internal].state === InternalState.OK) {
    return it as InternalCommand;
  }

  // a mounted extension's own declaration carries the chain it is inside, and everything
  // built under it -- its subcommands, and what they mount -- is built inside it too
  const ownChain = (it as { [MOUNT_CHAIN]?: readonly string[] })[MOUNT_CHAIN];
  if (ownChain !== undefined && mountChains.getStore() !== ownChain) {
    return mountChains.run(ownChain, () => initCommand(it, entryFile, baseDir, carried, lazy));
  }

  const decl = it as Command;
  const defer = lazy && decl.hooks?.init === undefined;

  // what a command that failed to initialize had already accepted, which is not asked again
  // when it is rebuilt from its own declaration
  const prior = Internal in it ? (it as InternalCommand)[Internal].aliases : undefined;

  if (!decl.name || typeof decl.name !== 'string') {
    throw diagnostic(
      TypeError,
      'SIGIL_COMMAND_NAME_INVALID',
      'Expected command name to be a non-empty string'
    );
  }

  log(`Initializing command "${decl.name}"`);

  const aliases = new Set<string>();
  const commands = new CommandRegistry();
  const options = new OptionRegistry();

  if (decl.run !== undefined && typeof decl.run !== 'function') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Invalid run function in "${escapeControls(decl.name)}" command`
    );
  }

  // the module at `path` *is* the command -- `loadCommand()` builds the merge
  // from its export and fills in only what the module left undefined -- so an
  // inline `run` beside a `path` is a handler that runs whenever the module
  // happens not to declare one, and a path that cannot be read is a hard error
  // however good the inline handler was. Refused where the schema is built,
  // the way two `default` siblings and a `...` hint on an option are, because
  // there is no right answer to pick and picking one silently is what makes it
  // a trapdoor
  if (decl.path !== undefined && decl.run !== undefined) {
    throw diagnostic(
      Error,
      'SIGIL_CONTRADICTORY_DECLARATION',
      `Cannot combine "path" with "run" in the "${escapeControls(decl.name)}" command: the module at "path" is the command, so an inline run would never be reached`
    );
  }

  if (decl.load !== undefined && typeof decl.load !== 'function') {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Invalid load function in "${escapeControls(decl.name)}" command`
    );
  }

  // `load` is `path` said as a function rather than as a file, so it is the
  // same statement and collides with the same things: three answers to "what
  // is this command" and no right one to pick between them. Refused here for
  // the reason the pair above is -- picking silently is what makes it a
  // trapdoor -- and refused against `path` as well, since a command with both
  // would fetch its module twice by two mechanisms and merge whichever won
  if (decl.load !== undefined && decl.run !== undefined) {
    throw diagnostic(
      Error,
      'SIGIL_CONTRADICTORY_DECLARATION',
      `Cannot combine "load" with "run" in the "${escapeControls(decl.name)}" command: the module "load" imports is the command, so an inline run would never be reached`
    );
  }

  if (decl.load !== undefined && decl.path !== undefined) {
    throw diagnostic(
      Error,
      'SIGIL_CONTRADICTORY_DECLARATION',
      `Cannot combine "load" with "path" in the "${escapeControls(decl.name)}" command: both name the module that is the command, so only one of them can be it`
    );
  }

  if (decl.hidden !== undefined && typeof decl.hidden !== 'boolean') {
    throw diagnostic(TypeError, 'SIGIL_DECLARATION_TYPE', hiddenTypeMessage(decl.name));
  }

  if (decl.passthrough !== undefined && typeof decl.passthrough !== 'boolean') {
    throw diagnostic(TypeError, 'SIGIL_DECLARATION_TYPE', passthroughTypeMessage(decl.name));
  }

  // a command that claims the rest of argv never has the parser read any of it,
  // so an argument, an option, a subcommand or an output format has nothing to
  // be declared for: each is dead on arrival, and the one that looks live --
  // an option the command's author expects to be parsed -- would be handed back
  // as a raw token instead. Refused where the schema is built, the way `path`
  // beside `run` is, and asked of what a lazily loaded module merged into its
  // placeholder came to, so a module that adds one is refused when it loads
  if (decl.passthrough === true) {
    for (const key of ['args', 'options', 'commands', 'format'] as const) {
      if (decl[key] !== undefined) {
        throw diagnostic(
          Error,
          'SIGIL_CONTRADICTORY_DECLARATION',
          passthroughConflictMessage(key, decl.name)
        );
      }
    }
  }

  if (decl.default !== undefined && typeof decl.default !== 'boolean') {
    throw diagnostic(TypeError, 'SIGIL_DECLARATION_TYPE', defaultTypeMessage(decl.name));
  }

  // what running the command does, as its author says (SIG-718). Asked of
  // whatever is initialized, which for a lazily loaded command is the merge of
  // its placeholder and its module -- so a placeholder's `readOnly` beside its
  // module's `destructive` is the same contradiction, refused when the module
  // loads
  for (const key of ANNOTATIONS) {
    if (decl[key] !== undefined && typeof decl[key] !== 'boolean') {
      throw diagnostic(TypeError, 'SIGIL_DECLARATION_TYPE', annotationTypeMessage(key, decl.name));
    }
  }
  if (decl.readOnly === true && decl.destructive === true) {
    throw diagnostic(
      Error,
      'SIGIL_CONTRADICTORY_DECLARATION',
      annotationConflictMessage(decl.name)
    );
  }

  const parsed = parseName(decl.name);

  for (const alias of parsed.aliases) {
    aliases.add(alias);
  }

  if (decl.alias !== undefined) {
    const aliasList = typeof decl.alias === 'string' ? [decl.alias] : decl.alias;
    if (Array.isArray(aliasList)) {
      for (const alias of aliasList) {
        if (typeof alias !== 'string') {
          throw diagnostic(
            TypeError,
            'SIGIL_DECLARATION_TYPE',
            'Expected command alias to be a string or list of strings'
          );
        }
        // the property is a list of names rather than a name string, and an alias is
        // a name typed on the command line as much as a route's is, so it is held to
        // every rule a route's name is by the same function (SIG-688). `!` would hide
        // the whole command in a name string, so stripping it here would publish a
        // command its author tried to hide, and taking it literally, as this used to,
        // registered `!ls`: a name a shell's history expansion eats before argv sees
        // it, printed in help. Whitespace or a `,` would have been one spelling nobody
        // can type as one word, and an empty one a spelling nobody can type at all
        const message =
          carried?.has(alias) || prior?.has(alias)
            ? undefined
            : invalidAlias(alias, `in the "${escapeControls(decl.name)}" command`);
        if (message !== undefined) {
          throw diagnostic(Error, 'SIGIL_COMMAND_NAME_INVALID', message);
        }
        aliases.add(alias);
      }
    } else {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected command alias to be a string or list of strings'
      );
    }
  }

  // args
  let argDecls = decl.args;
  if (parsed.args.length) {
    if (decl.args?.length) {
      throw diagnostic(
        Error,
        'SIGIL_CONTRADICTORY_DECLARATION',
        `Cannot combine command arguments with inline arguments "${escapeControls(decl.name)}"`
      );
    }
    argDecls = parsed.args;

    // the `args` half of the refusal above, for the spelling it cannot see: an
    // argument written into the name, `'tool <file>'`, is read from the name
    if (decl.passthrough === true) {
      throw diagnostic(
        Error,
        'SIGIL_CONTRADICTORY_DECLARATION',
        `Cannot combine "passthrough" with inline arguments in the "${escapeControls(decl.name)}" command: a passthrough command is handed the rest of argv untouched, so nothing in it is read as an argument`
      );
    }
  }

  // the list a hook is handed, which takes a declaration as `push()`'s argument. Made here
  // rather than with the registries because its refusals name the command, and the name
  // is only parsed by now
  const args = new ArgumentList(`the "${escapeControls(parsed.name)}" command`);

  if (argDecls !== undefined) {
    if (!Array.isArray(argDecls)) {
      throw diagnostic(TypeError, 'SIGIL_DECLARATION_TYPE', 'Expected arguments to be an array');
    }

    args.push(...initArgs(argDecls, `the "${escapeControls(parsed.name)}" command`, defer));
  }

  if (parsed.name !== decl.name) {
    log(`Command name changed "${decl.name}" -> "${parsed.name}"`);
  }

  // where the declaration came from has to be settled before its subcommands
  // are registered rather than after: a path one of them gives is relative to
  // the file that declared it, and asking after they are built is asking too
  // late
  //
  // a command left dirty by a failed init hook is rebuilt from scratch, so
  // recover the module it came from -- and the directory its paths were
  // resolved against, which is the file that declared the command rather than
  // the file its `path` resolved to, and is not recoverable from that file
  const dirty = Internal in it ? (it as InternalCommand)[Internal] : undefined;
  if (dirty) {
    entryFile ??= dirty.path;
    baseDir ??= dirty.baseDir;
  } else if (entryFile) {
    baseDir ??= dirname(entryFile);
  }

  const commandPath = decl.path;
  if (commandPath) {
    entryFile = resolveDeclaredPath(baseDir, commandPath);
  }

  // commands
  //
  // siblings are built in parallel and registered in the order they were
  // declared, which are two different things and used to be one: each was
  // added to the registry as its own build finished, so a sibling with less to
  // initialize registered first. The registry keys its lookup by name and alias
  // and a later registration wins a shared spelling, so which command a word
  // routed to came down to how long each took to build -- giving one of them an
  // option was enough to hand a spelling to the other. `Promise.all()` keeps
  // its results in input order whatever order they settle in, which is the
  // whole of the fix
  if (decl.commands !== undefined) {
    let built: InternalCommand[][];

    if (decl.commands && typeof decl.commands === 'string') {
      built = [await resolveCommandPath({ baseDir, file: decl.commands })];
    } else if (Array.isArray(decl.commands)) {
      built = await Promise.all(
        decl.commands.map((cmdOrPath) => resolveCommand({ baseDir, cmdOrPath }))
      );
    } else if (decl.commands && typeof decl.commands === 'object') {
      built = await Promise.all(
        Object.entries(decl.commands).map(([name, cmdOrPath]) =>
          resolveCommand({ baseDir, cmdOrPath, name })
        )
      );
    } else {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        'Expected commands to be one or more paths or an object'
      );
    }

    addSiblings(
      commands,
      decl.commands,
      built,
      (it as { [WALKED_SIBLINGS]?: ReadonlySet<InternalCommand> })[WALKED_SIBLINGS]
    );
  }

  // extensions, after the commands the app declared because those win a name
  const skippedExtensions = await mountExtensions(decl, commands, baseDir);

  // options
  if (decl.options !== undefined) {
    for (const opt of optionDeclarations(decl.options)) {
      options.addSync(opt, true, defer);
    }
  }

  // after the declaration's own options, so a command that declared `--format`
  // itself keeps it -- and here rather than in `parse()`, which is where the
  // other three free flags are added, because this one is the *command's*: it
  // exists only where a command opted in, so the registry every walk reads is
  // the one place it belongs. See `src/parser/format.ts`
  // what it returns is recorded on the command below, because the option says
  // which tokens select a format and the command says what they may name -- and
  // an explicit `false` has no option to be recorded on at all, which is what
  // makes it an opt-out rather than a spelling of absence
  const formats = registerFormats(options, decl.format, parsed.name);

  const cmd = Object.defineProperty(cloneDeclaration(decl, parsed, argDecls), Internal, {
    configurable: true,
    value: {
      aliases,
      args,
      baseDir,
      commands,
      formats,
      label: parsed.label,
      load: decl.load,
      // a placeholder has not pulled its module in yet; `loadCommand()`
      // flips this only once the import and the module's own init have
      // both succeeded
      loaded: false,
      options,
      path: entryFile,
      skippedExtensions,
      walked: (it as { [WALKED]?: boolean })[WALKED] === true,
      extension: (it as { [MOUNTED]?: MountedExtension })[MOUNTED],
      mountChain: mountChains.getStore(),
      // the command is not fully initialized until its init hooks have
      // run, so a hook that throws leaves it dirty and it is rebuilt the
      // next time it is initialized rather than silently accepted
      state: InternalState.Dirty,
    },
  }) as InternalCommand;

  // locked now, or by the registry that holds it when something first asks for it: see
  // `lockCommand()`, which also says what is locked and why
  if (defer) {
    deferLock(cmd);
  } else {
    lockCommandNow(cmd);
  }

  // `afterRun`, `beforeError` and `help` are fired elsewhere -- by `main()`, by
  // the error path and by the help module -- and are checked here anyway,
  // because those are the three places where a value that is not a function
  // does the most harm: two are reached only when something has already gone
  // wrong or finished, and the third only when somebody asks for help and gets
  // an error instead. `collectHooks()` ignores a non-function rather than
  // rejecting it, so without this an `afterRun: 'nope'` would parse and then do
  // nothing at all, which is the property that parses and silently lies.
  //
  // `subcommandLoaded` is in the list too (SIG-916). It was the one the list
  // left out, so `hooks: { subcommandLoaded: 'nope' }` parsed, ran fine while
  // nothing loaded, and failed with a bare `hook is not a function` naming
  // neither the hook nor the command the first time a subcommand did. The schema
  // side of all six was covered either way, because `parse()` walks
  // `Object.entries(schema.hooks)` and is generic over the name.
  //
  // The object itself is checked first, which is what the loop cannot do:
  // `hooks: 5` has no `afterRun` to read, so every hook came back `undefined`,
  // the answer for a command that declared none, and the whole declaration was
  // ignored without a word. Only a truthy one is refused, as the schema's own check
  // is: `hooks: cond && {...}` is `false` when it is off, and was always taken
  // for no hooks. An array is refused with it: it is an object, so it got past
  // `typeof`, and none of its entries is a hook -- every hook is one
  // function rather than a list, so an array is never what an author meant and
  // `hooks: []` was as ignored as `hooks: 5` had been
  //
  // and so is an object that is not plain (SIG-950): a hook is read by name, which
  // walks the prototype chain, and the copy below keeps only own properties, so
  // one on a prototype passed this and never ran, and a `Map` was no hooks at
  // all. `refusedHooks()` is the one definition, shared with `parse()` and the
  // wrappers that copy a schema's hooks
  if (refusedHooks(decl.hooks)) {
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      'Expected command hooks to be a plain object of hook names and callbacks'
    );
  }
  for (const name of [
    'afterRun',
    'beforeError',
    'help',
    'init',
    'parse',
    'subcommandLoaded',
  ] as const) {
    const hook = decl.hooks?.[name];
    if (hook !== undefined && typeof hook !== 'function') {
      throw diagnostic(
        TypeError,
        'SIGIL_DECLARATION_TYPE',
        `Expected command ${name} hook to be a function`
      );
    }
  }

  // read again, as it always was, and the command locked first if a hook arrived since it
  // was asked for at the top: a hook is handed a locked command whatever happened between
  const init = decl.hooks?.init;
  if (init !== undefined) {
    lockCommand(cmd);
  }
  await init?.({ cmd, ...cmd[Internal] });

  cmd[Internal].state = InternalState.OK;

  return cmd;
}

/**
 * Registers a declaration's commands, in order.
 *
 * `walked` is what a directory's walk found, which `loadCommand()` puts in the list or
 * map its `index` module is merged into (SIG-1460), and only those are treated
 * differently. A command the module declares by name replaces the walked one of that
 * name, which is then never registered, so that a spelling it shares with a walked
 * sibling stays that sibling's; one whose replacement is gated off stays, a map's key
 * as much as a list's entry (SIG-1490). A path that
 * brings another file for a walked name is refused, as two routes claiming one name are.
 * The walked file listed again is left out, since the walked command has what its
 * `commands.json` said -- and so is any path for the name of a walked command with no
 * file to compare, which is what a built app has.
 *
 * @param commands - The registry.
 * @param declared - The `commands` of the declaration.
 * @param built - What each entry of it came to.
 * @param walked - The walked commands among them, if it has any.
 */
function addSiblings(
  commands: CommandRegistry,
  declared: Command['commands'],
  built: InternalCommand[][],
  walked: ReadonlySet<InternalCommand> | undefined
): void {
  if (!walked) {
    for (const sibling of built.flat()) {
      commands.add(sibling);
    }
    return;
  }

  // what each group was built from, in the order the groups were built
  const map = !Array.isArray(declared) && typeof declared === 'object';
  const entries: unknown[] = Array.isArray(declared)
    ? declared
    : map
      ? Object.values(declared!)
      : [declared];
  const each = built.flatMap((group, i) =>
    group.map((sibling) => ({ entry: entries[i], sibling }))
  );

  // a map's key has already taken the walked command of its name out of the map. Where
  // what it declares is gated off there is nothing to replace it with, so it goes back,
  // first as the walked commands are (SIG-1490)
  if (map) {
    const keys = Object.keys(declared!);
    const present = new Set(each.map(({ sibling }) => sibling));
    const restored = [...walked].filter((cmd) => {
      const { name } = cmd;
      const replacement = built[keys.indexOf(name)];
      return (
        !present.has(cmd) &&
        replacement?.every(({ feature }) =>
          gatedOff(feature, () => `the "${escapeControls(name)}" command`)
        )
      );
    });
    each.unshift(...restored.map((sibling) => ({ entry: undefined, sibling })));
  }

  const source = (cmd: InternalCommand) => cmd[Internal].dir ?? cmd[Internal].path;

  // the walked commands still standing, by name: the ones in this list or map, since a
  // key of the module's own has already taken one out. Settled before any is
  // registered: an object lists integer keys first, wherever they were declared
  const held = new Map(
    each.filter(({ sibling }) => walked.has(sibling)).map(({ sibling }) => [sibling.name, sibling])
  );
  for (const { entry, sibling } of each) {
    const { feature, name } = sibling;
    if (
      !walked.has(sibling) &&
      typeof entry !== 'string' &&
      held.has(name) &&
      !gatedOff(feature, () => `the "${escapeControls(name)}" command`)
    ) {
      held.delete(name);
    }
  }

  for (const { entry, sibling } of each) {
    if (walked.has(sibling)) {
      if (!held.has(sibling.name)) {
        continue;
      }
    } else if (typeof entry === 'string') {
      const other = held.get(sibling.name);
      if (other) {
        const file = source(other);
        if (file === undefined || file === source(sibling)) {
          continue;
        }
        throw diagnostic(
          Error,
          'SIGIL_COMMAND_NAME_TAKEN',
          `Two commands are named "${escapeControls(sibling.name)}": ${escapeControls(file)} and ${escapeControls(source(sibling)!)}, so remove or rename one of the two`
        );
      }
    }
    commands.add(sibling);
  }
}

/**
 * Copies a command declaration into a fresh object for the library to own and
 * normalize.
 *
 * Every container is copied too — a consumer that reaches into `cmd.args`,
 * `cmd.commands`, or `cmd.options` and changes something must not be editing
 * the schema they handed in. Values inside those containers are shared, since
 * cloning a user's `run` handler or `transform` is not something a library can
 * do, but nothing here writes to them.
 *
 * @param decl - The caller's declaration.
 * @param parsed - The pieces parsed out of the declaration's name string.
 * @param argDecls - The effective argument declarations, inline or otherwise.
 * @returns A new command object.
 */
function cloneDeclaration(decl: Command, parsed: ParsedName, argDecls: Command['args']): Command {
  const cmd: Command = copyDeclaration(decl);

  cmd.name = parsed.name;

  // A `!` prefixed name and an explicit `hidden` are additive: either one
  // hides the command. An explicit `hidden: false` does not un-hide a `!`
  // prefixed name; drop the `!` to make the command visible.
  cmd.hidden = parsed.hidden || decl.hidden === true;

  // a description may have been written as a thunk, which is what lets a
  // command module's own `desc` be translated and lifted at the same time; see
  // `DescThunk`. Resolved here rather than in `initCommand()`'s body because
  // this is the one place the declaration becomes the library's own copy, and
  // resolved rather than left lazy so that `InternalCommand.desc` is a string
  //
  // guarded for the reason `initOption()` guards it: normalizing must not add a
  // key the declaration never carried, which is what the line above is the one
  // declared exception to
  if (decl.desc !== undefined) {
    cmd.desc = resolveDesc(decl.desc, () => `the "${escapeControls(parsed.name)}" command`);
  }

  if (argDecls !== undefined) {
    cmd.args = Array.isArray(argDecls) ? [...argDecls] : argDecls;
  }

  if (decl.commands && typeof decl.commands === 'object') {
    cmd.commands = (
      Array.isArray(decl.commands) ? [...decl.commands] : { ...decl.commands }
    ) as Command['commands'];
  }

  if (decl.options && typeof decl.options === 'object') {
    cmd.options = { ...decl.options };
  }

  // the hooks object is copied, so replacing one on the command a hook was
  // handed does not reach back into the caller's declaration and change what
  // every later parse of that schema does. One function rather than a list, so
  // there is nothing inside it left to copy: a caller that wants two things to
  // happen writes a hook that does both, or wraps the one that is there
  if (decl.hooks && typeof decl.hooks === 'object') {
    cmd.hooks = { ...decl.hooks };
  }

  return cmd;
}

/**
 * Mounts the extensions a declaration lists, as commands beside the ones it declared.
 *
 * **Nothing here may break the app.** An extension is whatever happens to be installed,
 * and one that cannot be read, or that takes a name the app already has, is *left out*
 * and recorded -- on the command, for `skippedExtensions()`, and under
 * `DEBUG=sigil:extensions`. What is refused is a declaration that is not one, which is
 * the app's own mistake and is thrown like any other -- a list, a value that is not a
 * path, a key that is not a name. The app's own commands win a name, and so does the
 * first of two extensions that claim one spelling (an alias): they are mounted in the
 * order the object lists its keys -- the order they were written, but for a key that is an
 * integer, which an object always lists first -- which is not the order a directory
 * happens to be read in.
 * A key is unique in an object, so two extensions cannot share a name.
 *
 * Read here and not in `parse()`, beside `commands`, so that everything that builds a
 * tree -- `parse()`, the completion command line, `commandSurface()` -- sees it, and so
 * that the schema a sigil extension loads can mount its own.
 *
 * @param decl - The declaration.
 * @param commands - The registry the app's own commands are already in.
 * @param baseDir - What a relative path is relative to.
 * @returns What was left out, or `undefined` when nothing was.
 */
async function mountExtensions(
  decl: Command,
  commands: CommandRegistry,
  baseDir: string | undefined
): Promise<SkippedExtension[] | undefined> {
  if (decl.extensions === undefined) {
    return undefined;
  }

  const declared = decl.extensions as unknown;
  const where = `the "${escapeControls(String(decl.name))}" command's extensions`;

  // a plain object only: a Map or a Date is an object too, and has no own keys to mount
  if (Object.prototype.toString.call(declared) !== '[object Object]') {
    const seen = Array.isArray(declared)
      ? 'a list'
      : declared === null
        ? 'null'
        : typeof declared === 'object'
          ? 'an object that is not a plain one'
          : `a ${typeof declared}`;
    throw diagnostic(
      TypeError,
      'SIGIL_DECLARATION_TYPE',
      `Expected extensions to be an object keyed by the name each is mounted as, such as { deploy: './deploy' }, and not ${seen}, in ${where}`
    );
  }
  const chain = mountChains.getStore();
  const skipped: SkippedExtension[] = [];
  const entries = Object.entries(declared as Record<string, unknown>);

  if (entries.length === 0) {
    return undefined;
  }

  // imported here and nowhere else, so that an app that declares no extension -- which is
  // nearly every app -- never loads the mount, the manifest reader or what they read (SIG-1349)
  const [{ mountExtension }, { normalizeDeclaration }] = await Promise.all([
    import('../../extensions/extension.js'),
    import('../../extensions/manifest.js'),
  ]);

  for (const [mountName, value] of entries) {
    // the key is the app's own statement and is held to what a route's name is: a literal,
    // with no name-string syntax, so `'deploy, d'` is refused rather than read as an alias
    const problem = routeNameProblem(mountName);
    if (problem !== undefined) {
      throw diagnostic(
        TypeError,
        'SIGIL_COMMAND_NAME_INVALID',
        `The extension name "${escapeControls(mountName)}" in ${where} ${problem}. It is the name the extension is mounted as, and is taken literally`
      );
    }

    const entry = normalizeDeclaration(value, where);
    const note = (reason: string): void => {
      extensionLog(`Skipping the extension "${mountName}" (${entry.path}): ${reason}`);
      // what was declared, so that a typed alias is known for the extension it names
      skipped.push({
        name: mountName,
        path: entry.path,
        ...(entry.alias?.length ? { alias: [...entry.alias] } : {}),
        reason,
      });
    };

    let built: InternalCommand;
    try {
      const { command } = mountExtension(mountName, entry, baseDir, chain);
      built = await initCommand(command, undefined, baseDir, undefined, true);
    } catch (err) {
      note(errorMessage(err));
      continue;
    }

    // every spelling, because a later registration wins a shared one and the app's own
    // commands -- and the extension before it -- are not to lose theirs
    const spellings = [built.name, ...built[Internal].aliases];
    const reserved = spellings.find((spelling) => BUILT_IN_NAMES.has(spelling));
    const taken = spellings.find((spelling) => commands.find(spelling) !== undefined);

    if (reserved !== undefined) {
      note(`"${reserved}" is a command the parser adds to every app`);
    } else if (taken !== undefined) {
      note(`the app already has a command called "${taken}"`);
    } else {
      commands.add(built);
    }
  }

  return skipped.length ? skipped : undefined;
}

/**
 * Resolves a path a declaration gave against the file that declared it.
 *
 * A relative path in a command module means there what it means in an `import`:
 * a file alongside that module. Left to resolve on its own it is relative to
 * the process's working directory instead, which for an installed CLI is
 * whatever directory the user happened to be standing in and has nothing to do
 * with where its command modules live.
 *
 * `resolve()` rather than `join()`, because an absolute path is already an
 * answer: joining one onto a base makes a path to nowhere out of a path that
 * was never ambiguous.
 *
 * @param baseDir - The directory the declaration's paths are relative to, or
 * `undefined` for a schema the app wrote inline, which has no file to be
 * relative to.
 * @param file - The path as it was declared.
 * @returns Where to look for the module.
 */
function resolveDeclaredPath(baseDir: string | undefined, file: string): string {
  return baseDir ? resolve(baseDir, file) : file;
}

/**
 * Builds the commands one entry of a `commands` declaration stands for.
 *
 * Builds and does not register: the caller registers every sibling once they
 * are all built, in declaration order, so that the order they finished in has
 * no say in which of them owns a shared spelling.
 *
 * @returns The commands, in the order they are to be registered -- one, unless
 *   the entry is an unnamed path to a directory of them.
 */
async function resolveCommand({
  baseDir,
  cmdOrPath,
  name,
}: {
  baseDir?: string;
  cmdOrPath: string | Command;
  name?: string;
}): Promise<InternalCommand[]> {
  if (cmdOrPath && typeof cmdOrPath === 'string') {
    return resolveCommandPath({ baseDir, file: cmdOrPath, name });
  }

  if (cmdOrPath && typeof cmdOrPath === 'object') {
    // the key a command is declared under names it, but that name belongs on
    // the copy `initCommand()` makes, not on the caller's object
    //
    // the declaration is inline, so it came from the same file its parent did
    // and its paths are relative to that file -- it has no module of its own
    // for them to be relative to, which is why the base is passed rather than
    // the entry file
    return [
      await initCommand(
        cmdOrPath.name === undefined ? { ...cmdOrPath, name } : cmdOrPath,
        undefined,
        baseDir,
        undefined,
        true
      ),
    ];
  }

  throw diagnostic(
    TypeError,
    'SIGIL_DECLARATION_TYPE',
    'Expected commands to be one or more paths or an object'
  );
}

/**
 * Builds whatever a declared path points at.
 *
 * A path names one command when the declaration named it -- the key it was
 * written under in a `commands` object -- and a directory *of* commands when it
 * did not. That asymmetry is the whole of it: `commands: './commands'` means
 * every entry inside becomes a sibling, which is the one place a single path
 * produces more than one command, while `commands: { db: './db' }` means one
 * command called `db` however many files are behind it.
 *
 * @returns The commands, in the order they are to be registered: a directory's
 *   routes come back sorted, which is `resolveRoutes()`'s order.
 */
async function resolveCommandPath({
  baseDir,
  file,
  name,
}: {
  baseDir?: string;
  file: string;
  name?: string;
}): Promise<InternalCommand[]> {
  const modulePath = resolveDeclaredPath(baseDir, file);

  if (name) {
    return [await commandAtPath(modulePath, name)];
  }

  // a package is one command even unnamed, because its module names itself.
  // Asked before the walk, since a package *is* a directory and walking one
  // would register its internals as commands
  const pkg = await registerCommandPackage(modulePath);
  if (pkg) {
    return [pkg];
  }

  const entries = readDirectory(modulePath);
  if (entries) {
    // `resolveRoutes()` reads the directory's `commands.json` out of the same
    // listing, so each route arrives already described
    const routed: InternalCommand[] = [];
    for (const route of resolveRoutes(modulePath, entries)) {
      routed.push(await routeCommand(route));
    }
    return routed;
  }

  const filename = moduleName(modulePath);

  if (!filename) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Unsupported command module "${escapeControls(modulePath)}"`
    );
  }

  // named by the file, which is a name the file system gave
  return [
    await initCommand(
      {
        name: assertRouteName(filename, `the file "${escapeControls(modulePath)}"`),
      },
      modulePath,
      undefined,
      undefined,
      true
    ),
  ];
}

/**
 * Builds the one command a named path points at.
 *
 * @param modulePath - Where to look.
 * @param name - What the declaration called it.
 * @returns The command, initialized but not necessarily loaded.
 */
async function commandAtPath(modulePath: string, name: string): Promise<InternalCommand> {
  // a package the declaration pointed at keeps the rule it has always had: its
  // module is imported now and names itself, which is why the key it was
  // written under does not win. Only a package a *walk* found is deferred and
  // named by its directory, because there the file system has already named it
  const pkg = await registerCommandPackage(modulePath);
  if (pkg) {
    return pkg;
  }

  const entries = readDirectory(modulePath);
  if (entries) {
    assertRoutable(entries, modulePath);
    // described by the declaration that named it, which is the schema rather
    // than a `commands.json`: the one a directory holds describes what is
    // *inside* it, and is read when this command is walked
    return directoryCommand(modulePath, { name });
  }

  if (!moduleName(modulePath)) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Unsupported command module "${escapeControls(modulePath)}"`
    );
  }

  return initCommand({ name }, modulePath, undefined, undefined, true);
}

/**
 * Refuses a directory with nothing in it that could be a command: it would
 * register a name that matches, runs nothing, and lists nothing, which is a
 * worse answer than saying the path is unusable.
 *
 * @param entries - The directory's listing.
 * @param dir - The directory.
 */
function assertRoutable(entries: NonNullable<ReturnType<typeof readDirectory>>, dir: string): void {
  if (!entries.some((entry) => routeName(entry, dir) !== undefined)) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Unsupported command module "${escapeControls(dir)}"`
    );
  }
}

/**
 * A command whose subcommands are the directory it sits on.
 *
 * Nothing about the directory is read here. The walk is deferred to
 * `loadCommand()`, which is what already defers a module's import, so the
 * directory is read when the command is matched or when help describes it and
 * not when the tree above it is built. That is what keeps a sixty-command tree
 * to one `readdir` per level argv actually names rather than one per level
 * there is -- and it is what bounds a cycle through a symlink, since nothing
 * walks a level nobody asked for.
 *
 * @param dir - The directory.
 * @param decl - What the command is called, and what its parent's
 *   `commands.json` says about it.
 * @returns The command, unwalked.
 */
async function directoryCommand(dir: string, decl: Command): Promise<InternalCommand> {
  const cmd = await initCommand(decl, undefined, undefined, undefined, true);

  // written after the fact for the reason `loadCommand()` writes `label` and
  // `loaded` after the fact: these are what the parser knows about a
  // placeholder, not something its declaration said. Nothing about what is
  // inside it is handed down: its own `commands.json`, if it has one, is read
  // when the level is walked, which is the only time anything needs it
  cmd[Internal].dir = dir;
  cmd[Internal].baseDir = dir;

  return cmd;
}

/**
 * What a route is declared as: its name, and whatever the `commands.json`
 * beside it said.
 *
 * The four properties a placeholder takes, which is the whole of the rule
 * about precedence: a route described by a `commands.json` is a placeholder
 * declared by hand, so its `desc` is what help shows until the module loads
 * and the module's own wins after, a `hidden` is additive, and an `alias` or a
 * `default` routes because it is read when the command is registered -- before
 * any module could be.
 *
 * @param route - The route.
 * @returns The declaration.
 */
function routeDeclaration(route: Route): Command {
  return {
    alias: route.alias && [...route.alias],
    default: route.default,
    desc: route.desc,
    feature: route.feature,
    hidden: route.hidden,
    name: route.name,
  };
}

/**
 * Builds the command one route is.
 *
 * The route has already settled everything about the file system: which of the
 * three kinds this is, what it is called, and what file is behind it. All that
 * is left is what a *command* is, which is what this layer knows and
 * `routes.ts` deliberately does not.
 *
 * @param route - The route.
 * @returns The command, unloaded either way.
 */
async function routeCommand(route: Route): Promise<InternalCommand> {
  if (route.kind === 'directory') {
    return directoryCommand(route.path, routeDeclaration(route));
  }

  // a package arrives already named and described by its own manifest, and a
  // module arrives with nothing but its path and what its `commands.json`
  // says -- what each still waits for is the import, which is `loadCommand()`'s.
  // Which of a package's manifest and a `commands.json` entry describes it is
  // `routes.ts`'s to settle, so that the build reads it the same way
  return initCommand(routeDeclaration(route), route.path, undefined, undefined, true);
}

/**
 * Reads a command's `path` that names a directory as a key's string value
 * naming it is read (SIG-1513): a package is its entry module, and any other
 * directory is walked, its `index` module being the command. The declaration
 * keeps its own name and properties, as beside a `path` to a file.
 *
 * Asked when the command loads rather than when it is built, so that a `path`
 * costs no read until argv or help reaches it.
 *
 * @param cmd - The command, with a `path`.
 * @throws If the declaration's own `commands` holds a name the directory does
 *   too: the walk would replace it without a word, where a built app, whose tree
 *   holds both as one object, would keep it. And for `passthrough` beside routes.
 */
function openDirectory(cmd: InternalCommand): void {
  const internal = cmd[Internal];
  const path = internal.path!;
  // asked of `stat` first, so that a path to a file is not a directory read
  const entries = statSync(path, { throwIfNoEntry: false })?.isDirectory() && readDirectory(path);
  if (!entries) {
    return;
  }

  const pkg = readPackage(path);
  if (pkg) {
    internal.path = pkg.entryFile;
    return;
  }

  assertRoutable(entries, path);

  // a second listing, only where the declaration has something the walk could
  // contradict
  if (internal.commands.size || cmd.passthrough) {
    const { routes } = readRoutes(path)!;
    // asked here as well as of the merge with an `index`, which a directory
    // with none never reaches
    if (cmd.passthrough && routes.length) {
      throw diagnostic(
        Error,
        'SIGIL_CONTRADICTORY_DECLARATION',
        passthroughConflictMessage('commands', cmd.name)
      );
    }
    for (const { name, alias = [] } of routes) {
      for (const spelling of [name, ...alias]) {
        const declared = internal.commands.find(spelling);
        const extension = declared?.[Internal].extension;
        // the app's own win a spelling over an extension, which was mounted
        // before the walk could say what they are
        if (declared && extension) {
          internal.commands.remove(declared);
          (internal.skippedExtensions ??= []).push({
            name: declared.name,
            path: extension.path,
            reason: `the app already has a command called "${spelling}"`,
          });
        } else if (spelling === name && declared?.name === name) {
          throw diagnostic(
            Error,
            'SIGIL_COMMAND_NAME_TAKEN',
            `Cannot register command "${escapeControls(name)}": the directory "${escapeControls(path)}" holds it, and "commands" declares it beside its "path"`
          );
        }
      }
    }
  }

  internal.dir = path;
  internal.path = undefined;
}

/**
 * Walks a directory command's own level, once.
 *
 * Its entries become its subcommands and an `index` module beside them is the
 * command itself. Reached from `loadCommand()`, which is the whole point: a
 * level is read when something asks for it.
 *
 * @param cmd - The directory command.
 */
export async function loadCommandDir(cmd: InternalCommand): Promise<void> {
  const internal = cmd[Internal];
  if (!internal.dir && internal.path) {
    openDirectory(cmd);
  }
  const { dir } = internal;

  if (!dir) {
    return;
  }

  log(`Walking command directory: ${dir}`);

  const level = readRoutes(dir);
  if (!level) {
    throw diagnostic(
      Error,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Command directory not found: ${escapeControls(dir)}`
    );
  }

  for (const route of level.routes) {
    internal.commands.add(await routeCommand(route));
  }

  // only a directory with something in it beside `index` has subcommands, so that one
  // without may claim the rest of argv (SIG-1489). A gated route counts: what the app
  // declares does not depend on what is on, and `sigil check` reads no feature
  internal.walked = level.routes.length > 0;

  // no package branch: a directory holding a `package.json` was resolved to its
  // entry module where it was discovered, so nothing that reaches here is one
  internal.path = level.index;
}

/**
 * Builds the command a package the declaration pointed at exports.
 *
 * Imported here rather than deferred, and that is the older rule kept rather
 * than an oversight: a package pointed at by a path is named by its own module
 * -- `commands: { foo: './pkg' }` registers whatever the package calls itself,
 * not `foo` -- and there is no way to know that name without reading it. A
 * package a walk *found* is the other case and is deferred, because the
 * directory it sits in has already named it.
 *
 * @param dir - The directory that may be a package.
 * @returns The command, or `undefined` when the directory is not a package.
 */
async function registerCommandPackage(dir: string): Promise<InternalCommand | undefined> {
  const pkg = readPackage(dir);
  if (!pkg) {
    return;
  }

  const { description, entryFile } = pkg;

  // the file URL rather than the path: an absolute path on Windows starts with
  // a drive letter, which the ESM loader reads as a scheme it does not know.
  // Through `importModule()`, for the reason `loadCommand()` is: a caller of
  // `main()` may have said how modules are imported
  const { default: cmd } = (await importModule(pathToFileURL(entryFile).href)) as {
    default?: Command;
  };

  if (!cmd || typeof cmd !== 'object') {
    throw diagnostic(
      TypeError,
      'SIGIL_COMMAND_MODULE_UNUSABLE',
      `Expected command package to default export an object: ${escapeControls(entryFile)}`
    );
  }

  // the module object is cached by the ESM loader and shared with every other
  // importer, so the package's name and description fill in a copy
  return initCommand(
    {
      ...cmd,
      desc: cmd.desc ?? description,
      // the module's own `name` is a declaration and is read as a name string;
      // the manifest's is a name the file system gave, and is taken as it is
      // with its scope off -- refused for what it says only when it is used, though
      // `readPackage()` above has already refused one that is not a string, since
      // Node does whether or not the module names itself
      name: cmd.name ?? packageRouteName(pkg, dir),
    },
    entryFile
  );
}
