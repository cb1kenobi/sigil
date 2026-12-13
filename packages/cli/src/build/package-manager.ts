/**
 * Which package manager installed an app, and what it is told to install with.
 *
 * `checkRuntime()` refuses an app whose `@ttylabs/sigil` is missing or out of range and
 * says what to run, and "npm install" was the one answer it had whatever the app used --
 * so a pnpm app was told to run the command that writes a `package-lock.json` beside its
 * `pnpm-lock.yaml` (SIG-1120).
 *
 * ## Read off the app, because nothing else says
 *
 * `sigil new` does not detect a manager: it asks which are *installed* and offers a
 * choice, which is a question about the machine and has nothing to say about an app that
 * already exists. And `npm_config_user_agent` names whichever manager invoked the
 * toolchain, which is nothing when it is run directly -- the reason `new` stopped reading
 * it. So the app is read, **directory by directory from the app's own upward** -- a workspace
 * keeps its lockfile at the root and the app is a package under it -- and the first directory
 * with an answer wins. In one directory the `packageManager` field, which is what corepack
 * reads and is the app's own statement, beats a lockfile; so a `yarn.lock` in the app's own
 * directory beats a field at the workspace root. Nothing found is `npm`, which ships with node
 * and is what a bare install has always meant.
 *
 * The walk goes to the file system root, as node's resolution does for the runtime, which is
 * right for that and only a convenience here: a stray lockfile in a home directory names the
 * manager of an app under it that has none of its own, and `devEngines.packageManager` is not
 * read. Both are the cost of one rule for every manager.
 *
 * The list is its own and not the scaffold's `MANAGERS`: that is what `sigil new` *offers*, a
 * row in a prompt, and this is what an existing app may already be using.
 *
 * ## What it does not do
 *
 * Yarn Plug'n'Play is not supported and nothing here is a mechanism for it: `yarn` is
 * read for what to print, so an app that has `node_modules` and a `yarn.lock` is told
 * `yarn add`. A Plug'n'Play app is refused by `checkRuntime()` before a line is printed.
 */

import { ancestorsOf } from './bundled-extensions.ts';
import type { DiscoveredApp } from './discover.ts';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The package managers an install line is written for. */
export const INSTALLERS = ['bun', 'npm', 'pnpm', 'vlt', 'yarn'] as const;

/** One of the package managers an install line is written for. */
export type Installer = (typeof INSTALLERS)[number];

/**
 * The lockfile each manager writes, in the order they are asked.
 *
 * One directory holding two is an app that was moved between managers, and which of them
 * it uses now is not something a file name can say; the order is only a stable answer.
 */
const LOCKFILES: readonly (readonly [file: string, manager: Installer])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['vlt-lock.json', 'vlt'],
];

/** Whether there is a file at a path: a lockfile can be megabytes, so it is not read to ask. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** What `packageManager` in a manifest names, if it names one this writes a line for. */
function declared(directory: string): Installer | undefined {
  try {
    const { packageManager } = JSON.parse(
      readFileSync(join(directory, 'package.json'), 'utf8')
    ) as { packageManager?: unknown };
    if (typeof packageManager !== 'string') {
      return undefined;
    }
    // `pnpm@12.21.0+sha512.abc`: the name is what is before the first `@`
    const name = packageManager.split('@')[0];
    return INSTALLERS.find((known) => known === name);
  } catch {
    // no manifest here, or not one that reads
    return undefined;
  }
}

/** What the lockfiles in a directory say, if there is one. */
function locked(directory: string): Installer | undefined {
  return LOCKFILES.find(([file]) => isFile(join(directory, file)))?.[1];
}

/**
 * The package manager an app says it was installed with.
 *
 * @param app - The app.
 * @returns The manager the nearest directory with a `packageManager` field or a lockfile
 *   names, or `undefined` when no directory does.
 */
export function detectedManager(app: DiscoveredApp): Installer | undefined {
  for (const dir of ancestorsOf(app)) {
    const found = declared(dir) ?? locked(dir);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/**
 * The package manager to tell an app to install with.
 *
 * @param app - The app.
 * @returns What `detectedManager()` says, or `npm`.
 */
export function packageManagerOf(app: DiscoveredApp): Installer {
  return detectedManager(app) ?? 'npm';
}

/**
 * The command that adds a package, as the manager spells it.
 *
 * @param manager - The manager.
 * @param spec - The package and range, already quoted for the shell it is printed for.
 * @returns The command line.
 */
export function addCommand(manager: Installer, spec: string): string {
  switch (manager) {
    case 'npm':
    case 'vlt':
      return `${manager} install ${spec}`;
    default:
      return `${manager} add ${spec}`;
  }
}

/** The files Yarn Plug'n'Play writes in place of a `node_modules`, current spelling first. */
const PNP_FILES = ['.pnp.cjs', '.pnp.js', '.pnp.loader.mjs'] as const;

/**
 * The Yarn Plug'n'Play file an app is installed with, if it is.
 *
 * Looked for beside the app's manifest and in every directory above it, since Yarn writes
 * one for a whole workspace. It says what the app was installed *with*, which is why it is
 * read only to explain a runtime that was not found: an app that has both a `.pnp.cjs` and
 * a `node_modules` that holds the runtime builds as it always did. And it is **not** taken
 * for the app's when the app says it uses another manager -- a `.pnp.cjs` left in a home
 * directory by a stray `yarn` must not send a pnpm app's author to configure Yarn.
 *
 * @param app - The app.
 * @returns The path of the file, or `undefined` when there is none.
 */
export function pnpFileOf(app: DiscoveredApp): string | undefined {
  const manager = detectedManager(app);
  if (manager !== undefined && manager !== 'yarn') {
    return undefined;
  }

  for (const dir of ancestorsOf(app)) {
    for (const file of PNP_FILES) {
      if (isFile(join(dir, file))) {
        return join(dir, file);
      }
    }
  }
  return undefined;
}
