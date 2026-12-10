import debug from '../debug/index.js';
import { isInside } from '../paths.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { satisfies } from './install/range.js';
import type { ExtensionProgram } from './manifest.js';
import { realpathSync, readFileSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { log } = debug('sigil:extensions');

/** The package whose copy a host shares: this one. */
const RUNTIME = '@ttylabs/sigil';

/** `@ttylabs/sigil` and every subpath of it, which is what a shared form imports. */
const RUNTIME_IMPORT = /^@ttylabs\/sigil(?:\/|$)/u;

/** The runtime a host is running, and where its package is. */
export interface HostRuntime {
  /** The package directory, absolute. */
  root: string;
  /** Its `version`. */
  version: string;
}

/**
 * The copy of `@ttylabs/sigil` this code is part of, when it is a package on disk.
 *
 * Found from where this module sits: the nearest `package.json` above it, and only when it
 * is `@ttylabs/sigil`'s. A host built by `sigil build` has the runtime bundled into its own
 * chunks -- tree-shaken, with nothing that answers to a subpath -- so the nearest manifest
 * is the app's and there is **no copy to share**, which is `undefined` here and not a guess
 * at a copy somewhere else on disk. A host run from source, or one that depends on the
 * package and is not bundled, is the case that has one.
 *
 * @param from - A `file:` URL to start from. This module's own, which is the point.
 * @returns The runtime, or `undefined` when this is not running from the package.
 */
export function hostRuntime(from: string = import.meta.url): HostRuntime | undefined {
  try {
    for (let dir = dirname(fileURLToPath(from)); ; dir = dirname(dir)) {
      let manifest: { name?: unknown; version?: unknown };
      try {
        manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as typeof manifest;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          return undefined;
        }

        if (dirname(dir) === dir) {
          return undefined;
        }
        continue;
      }

      return manifest.name === RUNTIME && typeof manifest.version === 'string'
        ? { root: dir, version: manifest.version }
        : undefined;
    }
  } catch {
    // a URL that is not a file, which is a bundle with no place on disk
    return undefined;
  }
}

/**
 * Whether an extension's shared form may be loaded by a host running this runtime.
 *
 * @param info - What `inspectExtension()` read: the shared module and the range it asks for.
 * @param host - The runtime the host is running, which is `undefined` where there is none to
 *   share.
 * @returns The shared module, or `undefined` for any reason it cannot be used. Never an
 *   error: a mismatch is meant to cost a second runtime and nothing else.
 */
export function chooseShared(
  info: Pick<ExtensionProgram, 'peer' | 'shared'>,
  host: HostRuntime | undefined
): string | undefined {
  if (info.shared === undefined || info.peer === undefined) {
    return undefined;
  }

  if (host === undefined) {
    log(`Loading the self-contained form: this host has no ${RUNTIME} package of its own`);
    return undefined;
  }

  // `workspace:*` and a range an `.npmrc` rewrites are not ranges `satisfies()` reads, so a
  // host does not share for them: it is never guessed at
  if (!satisfies(host.version, info.peer)) {
    log(
      `Loading the self-contained form: the host's ${RUNTIME} ${host.version} does not satisfy "${escapeControls(info.peer)}"`
    );
    return undefined;
  }

  return info.shared;
}

/** The directories whose modules' runtime imports are the host's, as written and as resolved. */
const scopes = new Set<string>();

/** Whether the hook has been registered, or found impossible. */
let registered: boolean | undefined;

/** An importer as a path, or `undefined` for one that is not a file. */
function pathOf(url: string | undefined): string | undefined {
  if (url === undefined || !url.startsWith('file:')) {
    return undefined;
  }

  try {
    return fileURLToPath(url);
  } catch {
    return undefined;
  }
}

/** Whether a module is one of an extension's own files, and not a dependency installed in it. */
function inScope(file: string): boolean {
  return [...scopes].some((root) => {
    if (!isInside(root, file)) {
      return false;
    }

    // what an extension installed for itself is not the extension: it asks for the runtime as
    // its own manifest says. Any case, because Windows reads a directory name without one
    return !file
      .slice(root.length)
      .split(sep)
      .some((part) => part.toLowerCase() === 'node_modules');
  });
}

/**
 * Registers, once, what answers a shared form's `@ttylabs/sigil` imports with the host's copy.
 *
 * `module.registerHooks()` is synchronous and in-thread, so there is no loader thread to
 * start and nothing to wait for. It is **the one place the host's module resolution is
 * touched**, and it answers only a specifier that names the runtime, asked by a file inside
 * a directory an extension is being shared from, below any `node_modules` in it -- every other
 * specifier, and every importer outside it, goes to the resolution that was there. Within the
 * directory it is the **package**, not the shared form's own graph, that is answered for: a
 * file cannot be told apart by what loaded it. Missing where there is no such function (Bun, which
 * has none today), and that is not a failure: the self-contained form loads instead.
 *
 * @param host - The runtime to resolve to.
 * @returns Whether the hook is in place.
 */
function install(host: HostRuntime): boolean {
  if (registered !== undefined) {
    return registered;
  }

  const register = (nodeModule as { registerHooks?: typeof nodeModule.registerHooks })
    .registerHooks;

  if (typeof register !== 'function') {
    log('Loading the self-contained form: this runtime has no module.registerHooks()');
    return (registered = false);
  }

  // a file in the host's package, which is where a specifier for the package resolves from:
  // by the name the package's own `exports` gives it
  const parent = pathToFileURL(join(host.root, 'package.json')).href;

  try {
    register({
      resolve(specifier, context, next) {
        if (!RUNTIME_IMPORT.test(specifier)) {
          return next(specifier, context);
        }

        const importer = pathOf(context.parentURL);
        if (importer === undefined || !inScope(importer)) {
          return next(specifier, context);
        }

        return next(specifier, { ...context, parentURL: parent });
      },
    });
  } catch (err) {
    log(`Loading the self-contained form: module.registerHooks() failed: ${errorMessage(err)}`);
    return (registered = false);
  }

  return (registered = true);
}

/**
 * The module to import for a sigil extension found on disk: its shared form where the host
 * can supply the runtime, and `undefined` where it cannot (SIG-1049).
 *
 * Deciding is {@link chooseShared}'s; this adds the host's own copy, and the hook that
 * makes the form's imports mean it, scoped to the extension's package directory.
 *
 * @param info - What `inspectExtension()` read.
 * @returns The shared module, or `undefined`: load the self-contained one.
 */
export function sharedModule(
  info: Pick<ExtensionProgram, 'path' | 'peer' | 'shared'>
): string | undefined {
  if (info.shared === undefined || info.peer === undefined) {
    return undefined;
  }

  const host = hostRuntime();
  const shared = chooseShared(info, host);

  if (shared === undefined || !install(host!)) {
    return undefined;
  }

  for (const root of spellings(info.path)) {
    scopes.add(root);
  }

  return shared;
}

/**
 * Takes an extension's directory back out of what the hook answers for.
 *
 * For a shared form that did not load: the self-contained one that is loaded in its place
 * asks for the runtime as it always did, and is not the host's to redirect.
 *
 * @param path - The extension's package directory, as it was given to {@link sharedModule}.
 */
export function unshare(path: string): void {
  for (const root of spellings(path)) {
    scopes.delete(root);
  }
}

/** A directory as written and as the file system resolves it, which is how a module is named. */
function spellings(path: string): string[] {
  const root = resolve(path);
  try {
    return [...new Set([root, realpathSync(root)])];
  } catch {
    // not there, and the import says so
    return [root];
  }
}
