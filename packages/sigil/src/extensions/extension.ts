import debug from '../debug/index.js';
import { mountContext } from '../i18n/engine.js';
import { importModule } from '../parser/command/import-module.js';
import type { Command, ExtensionDeclaration, MountedExtension, ParseState } from '../types.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import {
  type ExtensionEntry,
  ExtensionError,
  type ExtensionInfo,
  normalizeDeclaration,
  readExtension,
} from './manifest.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const { log } = debug('sigil:extensions');

/**
 * The extensions a mount is already inside, as real paths, outermost first.
 *
 * Carried on the declaration a sigil extension's schema becomes, under a symbol, so
 * that the `extensions` that declaration lists are asked whether they would mount
 * something already above them. That is the whole of the cycle guard: a link or a
 * hand-written `extensions` can make `a` mount `b` mount `a`, and every walk of the
 * tree -- help, completion, a surface -- would follow it for ever, because each
 * load builds new placeholders and nothing is ever *seen* twice. Refusing the mount
 * where it is made bounds all of them at once.
 */
export const MOUNT_CHAIN: unique symbol = Symbol('sigil.extensionChain');

/**
 * The chain of the extension whose commands are being built, for every `initCommand()`
 * under it: a subcommand of a mounted schema is a declaration of its own and carries
 * nothing, but its `extensions` are inside the same extension as the schema's.
 * `initCommand()` runs the build of a declaration that carries a `MOUNT_CHAIN` inside
 * this, and a command keeps the chain it was built under, so that a subcommand loaded
 * later -- by argv or by a walk -- is built under it again.
 */
export const mountChains: AsyncLocalStorage<readonly string[]> = new AsyncLocalStorage<
  readonly string[]
>();

/**
 * What marks a declaration as a mounted extension: `mountExtension()` sets it and
 * `initCommand()` reads it into `Internal.extension`.
 */
export const MOUNTED: unique symbol = Symbol('sigil.mounted');

/**
 * What `sigil build` writes beside a declaration whose extension it bundled (SIG-1012).
 *
 * Under a `Symbol.for()` key on the declaration, because the generated entry of a built
 * app is not written against this module and the key is the whole of the contract. A
 * declaration that carries one is mounted from what it says rather than from what is on
 * disk, which is the point: the extension was read when the app was built, and the machine
 * it runs on has no such directory.
 */
export const BUNDLED: unique symbol = Symbol.for('@ttylabs/sigil.bundledExtension');

/**
 * What a bundled declaration carries under {@link BUNDLED}.
 *
 * No path: the directory the extension was built from is the builder's, and an app that
 * carried it would publish the layout of a machine it never ran on and name it in an error.
 */
export interface Bundled {
  /** What the extension is for, from its manifest as it was when the app was built. */
  desc?: string;
  /** Tells this extension from another in the cycle guard: a digest, never a path. */
  id: string;
  /** Imports the module the build bundled, which is a chunk of the host. */
  load: () => Promise<unknown>;
}

/** What a mount is: the command to register, and what it was read as. */
export interface Mounted {
  command: Command;
  info: ExtensionInfo;
}

/**
 * Keys of a schema that mean something only to a program's root, and so to an extension
 * mounted as a command mean nothing at all.
 *
 * Dropped rather than refused -- a working app must not become unmountable for
 * carrying a `version` -- and dropped rather than left alone, because several of them
 * are read off whatever command a reader holds. `Command.help` is a *renderer* and a
 * schema's `help` is a boolean, and `default` marks a command the default among its
 * siblings, which would make the mount the host's own. `alias` and `hidden` are the
 * mount's identity, which the host's declaration owns.
 */
const ROOT_ONLY = [
  'alias',
  'completion',
  'default',
  'defaultLocale',
  'hidden',
  'locales',
  'quiet',
  'schema',
  'settings',
  'topicSeparator',
  'updateCheck',
  'version',
] as const;

/** The hooks a root fires and a command does not: they run once, from the schema of the run. */
const ROOT_ONLY_HOOKS = ['afterParse', 'beforeParse'] as const;

/**
 * Builds the command an extension is mounted as, from what is on disk.
 *
 * Reads the manifest and nothing else; the module of a sigil extension is imported when
 * argv names it, and a node or executable one is started then.
 *
 * @param name - The mount name: the key the declaration was under.
 * @param declaration - The value of `extensions` for it.
 * @param baseDir - What a relative path is relative to.
 * @param chain - The extensions this one is inside, as real paths, outermost first.
 * @returns The command, and what the path was read as.
 * @throws {ExtensionError} If it cannot be mounted, or would mount something it is inside.
 */
export function mountExtension(
  name: string,
  declaration: ExtensionDeclaration | ExtensionEntry,
  baseDir?: string,
  chain: readonly string[] = []
): Mounted {
  const entry = normalizeDeclaration(declaration);
  const bundled = (entry as { [BUNDLED]?: Bundled })[BUNDLED];
  const info =
    bundled === undefined ? readExtension(name, entry, baseDir) : bundledInfo(name, entry, bundled);

  const command: Command = { name: info.name };
  if (info.desc !== undefined) {
    command.desc = info.desc;
  }
  if (info.alias !== undefined) {
    command.alias = [...info.alias];
  }
  if (info.hidden !== undefined) {
    command.hidden = info.hidden;
  }

  if (info.kind === 'sigil') {
    // a bundled one has no directory here to ask about, and its digest is what it is
    const here = bundled === undefined ? realPath(info.path) : `bundled:${bundled.id}`;
    if (chain.includes(here)) {
      throw new ExtensionError(
        `The extension "${escapeControls(info.name)}" mounts itself: ${[...chain, here].map(escapeControls).join(' -> ')}`
      );
    }

    command.load = async () => {
      // a bundled one is part of the app, so there is nothing outside the binary to ask for
      if (bundled !== undefined) {
        return loadSchema(info, entry, [...chain, here], bundled.load);
      }

      // one found when the app ran is a file on disk, which `importModule()` loads in a
      // packaged binary as it does anywhere: `require()` in a Node single executable, and
      // `import()` in a Bun one
      return loadSchema(info, entry, [...chain, here]);
    };
  } else {
    command.passthrough = true;
    command.run = async (state: ParseState) => {
      // a chunk of its own: `node:child_process` is for the commands that run one, and
      // an app that mounts nothing of the kind does not pay to load it
      const { runProgram } = await import('./spawn.js');
      await runProgram(info, (state.passthrough as readonly string[] | undefined) ?? []);
    };
  }

  (command as { [MOUNTED]?: MountedExtension })[MOUNTED] = { kind: info.kind, path: info.path };

  return { command, info };
}

/**
 * What a bundled declaration is, without asking the disk.
 *
 * @param name - The mount name.
 * @param entry - The declaration.
 * @param bundled - What the build wrote on it.
 * @returns The same shape `readExtension()` gives for a sigil extension.
 */
function bundledInfo(name: string, entry: ExtensionEntry, bundled: Bundled): ExtensionInfo {
  return {
    alias: entry.alias,
    desc: entry.desc ?? bundled.desc,
    hidden: entry.hidden,
    kind: 'sigil',
    name,
    // as the app declared it, which is how `skippedExtensions()` and a message name it
    path: entry.path,
  };
}

/** Where a module came from, as a message says it: its file, or the bundle for a bundled one. */
function from(info: ExtensionInfo): string {
  return info.module === undefined ? 'the bundle' : escapeControls(info.module);
}

/** A real path, or the path itself where there is no such file. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * Imports the module of a sigil extension found on disk: its shared form where this host
 * can supply the runtime it leaves out, and the self-contained one otherwise (SIG-1049).
 *
 * A shared form that **fails to import** is not a failure of the extension: it is a copy of
 * the runtime that does not have what the form asked for, and the self-contained module is
 * always there. Only the import is retried. What the module's schema does once it is loaded
 * is the extension's own, and running it twice because the first answer was unwelcome would
 * be a second run of code with side effects.
 *
 * @param info - What was mounted.
 * @returns The module.
 */
async function importFromDisk(info: ExtensionInfo): Promise<unknown> {
  if (info.shared !== undefined && info.peer !== undefined) {
    // a chunk of its own: an app whose extensions ship no shared form never loads it
    const { sharedModule, unshare } = await import('./share.js');
    const shared = sharedModule(info);

    if (shared !== undefined) {
      try {
        return await importModule(pathToFileURL(shared).href);
      } catch (cause) {
        // the self-contained form asks for the runtime as it always did
        unshare(info.path);
        log(
          `The shared form of "${escapeControls(info.name)}" did not load, so its self-contained form does: ${errorMessage(cause)}`
        );
      }
    }
  }

  return importModule(pathToFileURL(info.module!).href);
}

/**
 * Imports a sigil extension's module and answers with its schema as a command.
 *
 * Whatever the generated entry of a built app accepts is accepted here: the module's
 * `default`, else its `schema`, as an object, a function (async or not) returning one,
 * or a promise of one. Anything that goes wrong is an {@link ExtensionError} naming
 * the extension, because this runs when argv named it and what is printed is what
 * the person at the terminal reads.
 *
 * @param info - What was mounted.
 * @param entry - The declaration, for the properties it owns.
 * @param chain - The extensions the schema's own `extensions` would be inside.
 * @param fetch - How to import the module. `importModule()` of the file by default; a
 *   bundled extension's is the chunk the build made of it.
 * @returns The module, as `load` wants it.
 */
async function loadSchema(
  info: ExtensionInfo,
  entry: ExtensionEntry,
  chain: readonly string[],
  fetch: () => Promise<unknown> = () => importFromDisk(info)
): Promise<{ default: Command }> {
  let schema: unknown;

  try {
    const module = (await fetch()) as {
      default?: unknown;
      schema?: unknown;
    };
    schema = module.default ?? module.schema;
    // the host's locale goes with the call, which is the one way it can reach the copy of
    // the runtime the extension carries: see `loadMountedCatalog()`
    schema = typeof schema === 'function' ? await schema(mountContext()) : await schema;
  } catch (cause) {
    throw new ExtensionError(
      `The "${escapeControls(info.name)}" extension could not be loaded from ${from(info)}: ${escapeControls(errorMessage(cause))}`,
      { cause }
    );
  }

  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new ExtensionError(
      `The "${escapeControls(info.name)}" extension does not export a schema: expected ${info.module === undefined ? 'the module in the bundle' : `its module ${from(info)}`} to have a default or a "schema" export that is an object, a function returning one, or a promise of one`
    );
  }

  return { default: asCommand(schema as Record<string, unknown>, info, entry, chain) };
}

/**
 * What a schema becomes when it is a command of somebody else's program.
 *
 * Carried whole: `run`, `args`, `options`, `commands`, `extensions`, `desc`, the
 * annotations, the command hooks, `baseDir` and `formats`. Not carried: what is the
 * root's alone -- see {@link ROOT_ONLY} -- and the two hooks a root fires, `beforeParse`
 * and `afterParse`, which fire from the schema of the run.
 *
 * The name is the mount's, never the schema's own: that is the program's name, and a
 * program mounted as `deploy` stays `deploy` whatever it calls itself.
 *
 * @param schema - What the module exported.
 * @param info - What was mounted.
 * @param entry - The declaration, whose `desc` beats the schema's.
 * @param chain - The extensions this one is inside, itself last.
 * @returns A declaration for the host to build.
 */
function asCommand(
  schema: Record<string, unknown>,
  info: ExtensionInfo,
  entry: ExtensionEntry,
  chain: readonly string[]
): Command {
  const command: Record<PropertyKey, unknown> = { ...schema };

  for (const key of ROOT_ONLY) {
    delete command[key];
  }

  // a boolean `help` is the schema's switch for the `--help` flag; a string or a function
  // is a command's own renderer, and is kept
  if (typeof command.help === 'boolean') {
    delete command.help;
  }

  const hooks = command.hooks;
  if (hooks && typeof hooks === 'object' && !Array.isArray(hooks)) {
    const kept = { ...hooks } as Record<string, unknown>;
    for (const key of ROOT_ONLY_HOOKS) {
      delete kept[key];
    }
    command.hooks = kept;
  }

  command.name = info.name;

  // the host's description of its own mount wins; otherwise the schema's, and failing
  // both the placeholder's (the manifest's) is carried over by `loadCommand()`
  if (entry.desc !== undefined) {
    command.desc = entry.desc;
  }

  // what a relative `commands` or `extensions` of the schema is relative to: the schema
  // says, and otherwise it is the directory its module sits in -- which a bundled one
  // has none of: its module is a chunk, and a relative path in it is the working
  // directory's, as an inline schema's is. `loadCommand()` takes it from here, because
  // a command a `load` fetched has no file to ask
  command.baseDir =
    typeof schema.baseDir === 'string' && schema.baseDir
      ? schema.baseDir
      : info.module === undefined
        ? undefined
        : dirname(info.module);

  command[MOUNT_CHAIN] = chain;

  return command as Command;
}
