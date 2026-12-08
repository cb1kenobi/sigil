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
 * What marks a declaration as a mounted extension, so that a command that `extension()`
 * built and the app put in `commands` itself is as much a mount as one `extensions`
 * made: `initCommand()` reads it into `Internal.extension`.
 */
export const MOUNTED: unique symbol = Symbol('sigil.mounted');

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
 * @param declaration - One entry of `extensions`.
 * @param baseDir - What a relative path is relative to.
 * @param chain - The extensions this one is inside, as real paths, outermost first.
 * @returns The command, and what the path was read as.
 * @throws {ExtensionError} If it cannot be mounted, or would mount something it is inside.
 */
export function mountExtension(
  declaration: ExtensionDeclaration | ExtensionEntry,
  baseDir?: string,
  chain: readonly string[] = []
): Mounted {
  const entry = normalizeDeclaration(declaration);
  const info = readExtension(entry, baseDir);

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
    const here = realPath(info.path);
    if (chain.includes(here)) {
      throw new ExtensionError(
        `The extension "${escapeControls(info.name)}" mounts itself: ${[...chain, here].map(escapeControls).join(' -> ')}`
      );
    }

    command.load = async () => {
      // asked here and not when the app starts, so an app that mounts none never asks
      const { compiledHost } = await import('../updates/host.js');
      if (await compiledHost()) {
        throw new ExtensionError(
          `The "${escapeControls(info.name)}" extension is a sigil app, and a packaged binary cannot mount one: it has no module loader for a file outside itself. Mount it as a Node program, or build it into the app`
        );
      }

      // the extensions this is inside: the ones it was mounted under, and the ones the
      // command it was declared in was built under -- an `extension()` in `commands` is
      // made before anything is known about where it will sit
      const outer = (mountChains.getStore() ?? []).filter((path) => !chain.includes(path));

      return loadSchema(info, entry, [...outer, ...chain, here]);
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
 * Builds the placeholder command for an extension.
 *
 * Synchronous, and reads the manifest only: a sigil app becomes a command with a
 * `load` that imports its module when argv names it, and a Node program or an
 * executable becomes a `passthrough` command that spawns it. What a placeholder is
 * given -- `name`, `desc`, `alias`, `hidden` -- is what help lists before anything is
 * loaded.
 *
 * @param declaration - A path to a package directory or a file, or an object that names
 *   the mount.
 * @param baseDir - What a relative path is relative to; the working directory when left out.
 * @returns A command declaration for `commands`.
 * @throws {ExtensionError} If there is nothing at the path that can be mounted.
 */
export function extension(declaration: ExtensionDeclaration, baseDir?: string): Command {
  return mountExtension(declaration, baseDir).command;
}

/** A real path, or the path itself where there is no such file. */
export function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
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
 * @returns The module, as `load` wants it.
 */
async function loadSchema(
  info: ExtensionInfo,
  entry: ExtensionEntry,
  chain: readonly string[]
): Promise<{ default: Command }> {
  let schema: unknown;

  try {
    const module = (await importModule(pathToFileURL(info.module!).href)) as {
      default?: unknown;
      schema?: unknown;
    };
    schema = module.default ?? module.schema;
    schema = typeof schema === 'function' ? await schema() : await schema;
  } catch (cause) {
    throw new ExtensionError(
      `The "${escapeControls(info.name)}" extension could not be loaded from ${escapeControls(info.module!)}: ${escapeControls(errorMessage(cause))}`,
      { cause }
    );
  }

  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new ExtensionError(
      `The "${escapeControls(info.name)}" extension does not export a schema: expected its module ${escapeControls(info.module!)} to have a default or a "schema" export that is an object, a function returning one, or a promise of one`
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
  // says, and otherwise it is the directory its module sits in. `loadCommand()` takes
  // it from here, because a command a `load` fetched has no file to ask
  command.baseDir =
    typeof schema.baseDir === 'string' && schema.baseDir ? schema.baseDir : dirname(info.module!);

  command[MOUNT_CHAIN] = chain;

  return command as Command;
}
