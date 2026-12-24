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
 * with an answer wins, so a `yarn.lock` in the app's own directory beats a field at the
 * workspace root. Nothing found is `npm`, which ships with node and is what a bare install has
 * always meant.
 *
 * The walk **stops at a boundary, inclusive**: the nearest directory that holds a `.git` (a
 * directory, or the file a worktree or a submodule has), a `pnpm-workspace.yaml`, or a
 * `package.json` with `workspaces`, or a `vlt.json` with them -- a repository's top, or a workspace's root, which is
 * where the lockfile of everything under it is. A `.git` with a workspace root above it is
 * **not** a boundary, because a submodule or a clone checked into a workspace is a member of it
 * and its lockfile is at that root: the walk goes on to the workspace root and stops there. It
 * does not read the workspace's member globs to ask whether the repository is one of them, so a
 * clone the workspace does not list is still read as a member. It never goes above the user's
 * home directory, and reads that directory only when the app is in it, where it ends the walk
 * too. On Windows that directory is the kernel's path (`realpathSync.native`), folded once:
 * case-folding was already the comparison, and the native call is what makes an 8.3 short name
 * the same home, which `realpathSync` does not say (SIG-1178). Off Windows the comparison is
 * exact, so a difference only in case on macOS is still not the home directory. That is not how
 * node resolves the runtime, which goes to the file system root and is another walk
 * (`ancestorsOf()`): a lockfile or `.pnp.cjs` in a home directory is a stray one, and it named
 * the manager of every app below it that had none of its own (SIG-1150). The file system root
 * is read when it is a workspace root or holds a `.git`, and dropped otherwise, so a lockfile
 * at an undeclared root cannot name a manager (SIG-1178). The directories between the app and
 * the root are still read, because a workspace can sit in any of them.
 *
 * Within one directory the answer is, in order: `devEngines.packageManager` (what npm and pnpm
 * read to refuse a different manager, so the app's most explicit statement), the
 * `packageManager` field (corepack's), then a lockfile, then a `pnpm-workspace.yaml` -- which only
 * pnpm writes, and is all a workspace has before its first install. A `devEngines` entry or a field naming a
 * manager this writes no line for is not an answer and the next kind is asked.
 *
 * A pnpm app that **is** the workspace root (a `pnpm-workspace.yaml` in its own directory) is told
 * `pnpm add -w`: pnpm 9 refuses to add to a workspace root without it (`ERR_PNPM_ADDING_TO_ROOT`)
 * and 10 and later do not mind either way, measured -- see `installCommand()`.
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

import { ancestorsOf, type AppRoot } from './runtime.ts';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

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

/** The manager a name names, if it is one this writes a line for. */
function known(name: unknown): Installer | undefined {
  return typeof name === 'string' ? INSTALLERS.find((manager) => manager === name) : undefined;
}

/** A directory's `package.json`, or `undefined` when there is none or it does not read. */
function manifestOf(directory: string): Record<string, unknown> | undefined {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
    return typeof manifest === 'object' && manifest !== null && !Array.isArray(manifest)
      ? (manifest as Record<string, unknown>)
      : undefined;
  } catch {
    // no manifest here, or not one that reads
    return undefined;
  }
}

/**
 * What a manifest declares: `devEngines.packageManager` (an object, or a list of them, of which
 * the first naming a known manager is the answer), then `packageManager`.
 */
function declared(manifest: Record<string, unknown> | undefined): Installer | undefined {
  const dev = (manifest?.devEngines as { packageManager?: unknown } | undefined)?.packageManager;
  for (const entry of Array.isArray(dev) ? dev : [dev]) {
    const found = known((entry as { name?: unknown } | null | undefined)?.name);
    if (found !== undefined) {
      return found;
    }
  }

  const field = manifest?.packageManager;
  // `pnpm@12.21.0+sha512.abc`: the name is what is before the first `@`
  return typeof field === 'string' ? known(field.split('@')[0]) : undefined;
}

/** The `workspaces` of a directory's `vlt.json`, or `undefined`: vlt's own workspace file. */
export function vltWorkspaces(directory: string): unknown {
  try {
    const config: unknown = JSON.parse(readFileSync(join(directory, 'vlt.json'), 'utf8'));
    return (config as { workspaces?: unknown } | null)?.workspaces ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * What the lockfiles in a directory say, or, when there is none, the file only one manager
 * writes: vlt's `vlt.json` with workspaces, or a `pnpm-workspace.yaml`.
 */
function locked(directory: string): Installer | undefined {
  return (
    LOCKFILES.find(([file]) => isFile(join(directory, file)))?.[1] ??
    // no lockfile yet: a workspace that has not been installed still says whose it is
    (vltWorkspaces(directory) !== undefined
      ? 'vlt'
      : isFile(join(directory, 'pnpm-workspace.yaml'))
        ? 'pnpm'
        : undefined)
  );
}

/** Whether a directory is a workspace's root, which is where the lockfile of every member is. */
export function isWorkspaceRoot(
  directory: string,
  manifest: Record<string, unknown> | undefined = manifestOf(directory)
): boolean {
  return (
    isFile(join(directory, 'pnpm-workspace.yaml')) ||
    (manifest?.workspaces !== undefined && manifest.workspaces !== null) ||
    vltWorkspaces(directory) !== undefined
  );
}

/** The user's home directory by its real path, or `undefined` when there is not one to name. */
function homeDirectory(): string | undefined {
  try {
    return realpathSync(homedir());
  } catch {
    return undefined;
  }
}

/**
 * The directory Windows calls `path`. `realpathSync` leaves an 8.3 short name unexpanded
 * (`RUNNER~1`, which is how a junction stores a target) and can keep the casing it was asked
 * in. `realpathSync.native` is the kernel's path: the long name, in the casing on disk
 * (SIG-1178). A path it cannot resolve is returned as it was given.
 */
function windowsPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/**
 * Whether `dir` is the home directory `home`. Off Windows the strings are the answer. On
 * Windows `home` is already the kernel's path, folded once for the walk, and `dir` is asked
 * the same way. Folding case was already the comparison (SIG-1150). The native call is what
 * makes an 8.3 short name the same directory (SIG-1178). What the native call cannot resolve
 * is folded as it was given, since the volume is not case sensitive.
 */
function same(dir: string, home: string): boolean {
  if (process.platform !== 'win32') {
    return dir === home;
  }

  return windowsPath(dir).toLowerCase() === home;
}

/**
 * The part of an app's ancestors that is below the home directory: the home directory is kept
 * only when it is the app's own, and ends the list.
 */
function belowHome(dirs: readonly string[]): string[] {
  const home = homeDirectory();
  // home's kernel path, once: same() asks again for each ancestor, and home does not change
  const homeKey =
    home === undefined
      ? undefined
      : process.platform === 'win32'
        ? windowsPath(home).toLowerCase()
        : home;
  // the home directory, by its index, which only the app's own directory may be and be read.
  // asked before the root, so a root that is home is not probed
  const end = homeKey === undefined ? -1 : dirs.findIndex((dir) => same(dir, homeKey));
  return end === -1 ? [...dirs] : dirs.slice(0, Math.max(end, 1));
}

/**
 * Whether a directory is inside a git repository: it or one above it holds a `.git`, short of
 * the home directory, so a dotfiles repository there does not count.
 *
 * @param app - The directory.
 * @returns Whether there is one.
 */
export function inRepository(app: AppRoot): boolean {
  return belowHome([...ancestorsOf(app)]).some((dir) => existsSync(join(dir, '.git')));
}

/**
 * The directories an app's package manager is read from: the app's own, then each one above it
 * up to a boundary (inclusive) or short of the home directory, whichever is nearer -- except that
 * an app in the home directory reads it and stops there. A workspace root is a boundary, and so
 * is a `.git` with no workspace root above it short of the home directory. The file system root
 * is among them when it is a workspace root or holds a `.git`, and is left out when it is
 * neither, unless it is the app's own directory.
 *
 * @param app - The app.
 * @returns Each directory with its manifest, which the boundary check had to read anyway.
 */
export function* managedDirectories(
  app: AppRoot
): Generator<{ dir: string; manifest: Record<string, unknown> | undefined }> {
  const dirs = [...ancestorsOf(app)];
  const within = belowHome(dirs);

  for (const [index, dir] of within.entries()) {
    const manifest = manifestOf(dir);
    // the root stays in `within` either way, so a submodule below a workspace there still sees
    // it. It is yielded only when it declares a project: a bare lockfile at the root named
    // every app outside home that had no nearer boundary (SIG-1178)
    const root = index === within.length - 1 && within.length > 1 && dirname(dir) === dir;
    if (root && !isWorkspaceRoot(dir, manifest) && !existsSync(join(dir, '.git'))) {
      return;
    }
    yield { dir, manifest };

    if (isWorkspaceRoot(dir, manifest)) {
      return;
    }
    // a repository is the boundary unless it is a member of a workspace above it: a submodule,
    // or a clone checked into one
    if (
      existsSync(join(dir, '.git')) &&
      !within.slice(index + 1).some((above) => isWorkspaceRoot(above, manifestOf(above)))
    ) {
      return;
    }
  }
}

/**
 * The package manager an app says it was installed with.
 *
 * @param app - The app.
 * @returns The manager the nearest directory with a `devEngines.packageManager`, a
 *   `packageManager` field, a lockfile or a `pnpm-workspace.yaml` names, within the walk's boundary, or `undefined` when
 *   no directory does.
 */
export function detectedManager(app: AppRoot): Installer | undefined {
  for (const { dir, manifest } of managedDirectories(app)) {
    const found = declared(manifest) ?? locked(dir);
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
export function packageManagerOf(app: AppRoot): Installer {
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

/**
 * The command that installs the runtime into an app, as its package manager spells it.
 *
 * @param app - The app.
 * @param spec - The package and range, already quoted for the shell it is printed for.
 * @returns The command line: `addCommand()` for `packageManagerOf()`, with `-w` for a pnpm app
 *   whose own directory is a pnpm workspace root. Measured on pnpm 9.15.9, 10.34.10, 11.29.1 and
 *   12.23.0 adding a tarball at a workspace root: 9 exits 1 with `ERR_PNPM_ADDING_TO_ROOT` and
 *   `-w` is what it asks for, the others add it either way, and all four accept `-w`. Only the
 *   app's **own** directory takes it, since `-w` adds to the root and a member package that
 *   asked for it would put the runtime in the wrong manifest.
 */
export function installCommand(app: AppRoot, spec: string): string {
  const manager = packageManagerOf(app);
  const [root] = ancestorsOf(app);
  return manager === 'pnpm' && root !== undefined && isFile(join(root, 'pnpm-workspace.yaml'))
    ? addCommand(manager, `-w ${spec}`)
    : addCommand(manager, spec);
}

/** The files Yarn Plug'n'Play writes in place of a `node_modules`, current spelling first. */
const PNP_FILES = ['.pnp.cjs', '.pnp.js', '.pnp.loader.mjs'] as const;

/**
 * The Yarn Plug'n'Play file an app is installed with, if it is.
 *
 * Looked for beside the app's manifest and in the directories above it that the manager is read
 * from, since Yarn writes one for a whole workspace. It says what the app was installed *with*,
 * which is why it is read only to explain a runtime that was not found: an app that has both a `.pnp.cjs` and
 * a `node_modules` that holds the runtime builds as it always did. And it is **not** taken
 * for the app's when the app says it uses another manager -- a `.pnp.cjs` left in a home
 * directory by a stray `yarn` must not send a pnpm app's author to configure Yarn.
 *
 * @param app - The app.
 * @returns The path of the file, or `undefined` when there is none.
 */
export function pnpFileOf(app: AppRoot): string | undefined {
  const manager = detectedManager(app);
  if (manager !== undefined && manager !== 'yarn') {
    return undefined;
  }

  for (const { dir } of managedDirectories(app)) {
    for (const file of PNP_FILES) {
      if (isFile(join(dir, file))) {
        return join(dir, file);
      }
    }
  }
  return undefined;
}
