/**
 * An extension's dependencies: found, installed by a package manager, and checked.
 *
 * A package that is not built -- an npm package with a `bin`, say -- names what it
 * needs in `dependencies` and expects somebody to fetch it. This is that step, run
 * in the directory an install has just extracted and before anything is moved into
 * the store, so a failure leaves nothing behind.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { which } from '../../which.js';
import type { Manifest } from './package.js';
import { registryFor } from './registry.js';
import type { ChildProcess } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

/** The package managers that are tried, in order: npm ships with node. */
interface Manager {
  /** What it is called on `PATH`. */
  readonly name: string;
  /** What it is asked, which is the same things in each one's own spelling. */
  readonly args: readonly string[];
}

/**
 * What is asked of each, and why each flag is there.
 *
 * Production dependencies only; **no install script**, which is the only thing
 * between a package and a program run at install time; no lockfile written back,
 * so the extension's directory holds what the package shipped plus `node_modules`;
 * and no peer dependencies, which are the host's to provide -- npm would otherwise
 * install a second `@ttylabs/sigil` beside an extension that peers on it. `pnpm`
 * is told to ignore a workspace, since the extensions directory may sit inside
 * one and the install would otherwise go to its root. `yarn` is the classic CLI's
 * spelling, which Berry does not accept, so Yarn 2 and later is refused first.
 */
const MANAGERS: readonly Manager[] = [
  {
    args: [
      'install',
      '--omit=dev',
      '--legacy-peer-deps',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      '--loglevel=error',
    ],
    name: 'npm',
  },
  {
    args: [
      'install',
      '--prod',
      '--ignore-scripts',
      '--ignore-workspace',
      '--no-lockfile',
      '--config.auto-install-peers=false',
      // a `.pnpmfile.cjs` is code pnpm runs on install, `--ignore-scripts` or not; and a
      // `packageManager` field would have pnpm fetch and switch to another pnpm
      '--ignore-pnpmfile',
      '--config.manage-package-manager-versions=false',
    ],
    name: 'pnpm',
  },
  {
    args: ['install', '--production', '--omit=peer', '--ignore-scripts', '--no-save'],
    name: 'bun',
  },
  {
    args: ['install', '--production', '--ignore-scripts', '--no-lockfile', '--non-interactive'],
    name: 'yarn',
  },
];

/**
 * The configuration a package manager reads from the directory it runs in, which
 * a downloaded package can carry and an install has no business honoring: a
 * `registry` that sends the dependencies somewhere else, a `yarnPath` that is a
 * script it will run, a `.pnpmfile.cjs` that is one. They are the publisher's repository's, and the user's own
 * are in their home directory and in the environment, which is untouched.
 */
const PROJECT_CONFIG = [
  '.npmrc',
  '.pnpmfile.cjs',
  '.pnpmfile.mjs',
  '.yarnrc',
  '.yarnrc.yml',
  'bunfig.toml',
  'pnpm-workspace.yaml',
];

/** How long a package manager has. Long, because the alternative to waiting is failing an install that was going to work. */
const TIMEOUT = 10 * 60_000;

/** How much of what it printed is kept: the end, which is where a failure is said. */
const OUTPUT_MAX = 16 * 1024;

/** How many packages are named in the warning about install scripts. */
const NAMED = 8;

/** The most packages looked at for an install script, so a pathological tree ends. */
const SCANNED_MAX = 20_000;

/** A package name as a directory under `node_modules`, scoped or not, and never a path. */
const DEPENDENCY_NAME = /^(?:@[^/\\]+\/)?[^/\\.][^/\\]*$/;

/**
 * Installs what a package depends on, if it is not already there.
 *
 * A no-op when every entry of `dependencies` is already inside `dir/node_modules`,
 * which is a built sigil extension (it has none) and a package that ships its own
 * (`bundleDependencies`). Otherwise a package manager is run in `dir` with the
 * flags above, so the extension keeps a `node_modules` of its own and two
 * extensions never share a version of anything.
 *
 * Nothing the packages declare is run. What that costs is a dependency that needs
 * its install script to work -- a native addon -- and the answer is the warning
 * that comes back: named, not refused, because a package can list one that its
 * extension never loads.
 *
 * `.npmrc`, a private registry and a proxy are the package manager's own to read,
 * which is a reason to use one: what comes out of this function is whatever
 * `npm install` would have done in that directory -- with the one exception of
 * `options.registry`, which is passed to it.
 *
 * @param dir - The extracted package.
 * @param manifest - Its manifest.
 * @param options - `registry` is a registry the caller named, which the manager is told of
 *   and is read as `registryFor()` reads the option; without one the manager's own
 *   configuration decides. `timeout` is in milliseconds.
 * @returns Warnings for the caller to show, which is empty when there is nothing to say.
 * @throws A `CLIError` for a dependency whose name is not one, when no package
 *   manager is on `PATH`, when the only one is Yarn 2 or later, when one fails (with
 *   what it printed), and when a dependency came out as a link to somewhere outside the package.
 */
export async function installDependencies(
  dir: string,
  manifest: Manifest,
  options: { readonly registry?: string | undefined; readonly timeout?: number } = {}
): Promise<readonly string[]> {
  const names = dependencyNames(manifest);

  if (names.every((name) => present(dir, name))) {
    return [];
  }

  // read here and not earlier: a registry that nothing is going to use is not one to refuse
  const registry = options.registry === undefined ? undefined : registryFor('', options.registry);
  const manager = await findManager();
  const timeout = options.timeout ?? TIMEOUT;

  if (manager.name === 'yarn') {
    await assertClassicYarn(manager, dir, timeout);
  }

  await run(manager, manager.args, dir, timeout, "install the package's dependencies", registry);

  for (const name of names) {
    assertInstalled(dir, name, manager.name);
  }

  assertContained(dir);

  return warn(installScripts(dir));
}

/** The names `dependencies` lists, each one a name and none a path. */
function dependencyNames(manifest: Manifest): string[] {
  const { dependencies } = manifest;

  if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
    return [];
  }

  const names = Object.keys(dependencies);

  for (const name of names) {
    if (!DEPENDENCY_NAME.test(name)) {
      throw new CLIError(
        `The package depends on ${escapeControls(name)}, which is not a name a package can have.`
      );
    }
  }

  return names;
}

/** Whether `node_modules` already holds a dependency. */
function present(dir: string, name: string): boolean {
  return existsSync(join(dir, 'node_modules', name, 'package.json'));
}

/** The first package manager on `PATH`, or the reason there is none. */
async function findManager(): Promise<Manager & { readonly path: string }> {
  for (const manager of MANAGERS) {
    const path = await which(manager.name);

    if (path !== undefined) {
      return { ...manager, path };
    }
  }

  throw new CLIError(
    'The package depends on other packages, and installing them needs a package manager, and none is on PATH. Install npm (it comes with Node) and try again.'
  );
}

/**
 * The environment a package manager runs in: this process's, and a registry in the
 * two spellings that are read between them by npm, pnpm and bun.
 *
 * A registry **in the environment** and not on the command line, because the
 * arguments are joined into one command line through `cmd.exe` for a `.cmd` and a
 * registry is a user's string -- an `&` is legal in a URL path and is a second command
 * there. Both spellings because pnpm 12 reads `pnpm_config_registry` and ignores
 * `npm_config_registry` (measured), while npm and bun read the latter. The variables the
 * caller's own environment already has for a registry -- those two, bun's and yarn's -- are removed first, in whatever case, since
 * which of `npm_config_registry` and `NPM_CONFIG_REGISTRY` wins is npm's to say and the
 * caller said where to look.
 */
function childEnv(registry?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' };

  if (registry !== undefined) {
    for (const key of Object.keys(env)) {
      if (
        /^(?:(?:npm|pnpm|bun)_config_registry|yarn_registry|yarn_npm_registry_server)$/i.test(key)
      ) {
        delete env[key];
      }
    }

    // npm writes its own with a trailing slash, and a path is a prefix
    env.npm_config_registry = `${registry}/`;
    env.pnpm_config_registry = `${registry}/`;
  }

  return env;
}

/**
 * Refuses Yarn 2 and later, which is not the `yarn` this step's flags are for.
 *
 * It is asked its version rather than guessed from the name, in the package's
 * directory with the configuration it carries already removed -- the same place and
 * the same state the install would run in, which is also where a `packageManager`
 * field makes a corepack shim answer as the version it names. A version this cannot
 * read is let through: the install then says what it says.
 */
async function assertClassicYarn(
  manager: Manager & { readonly path: string },
  dir: string,
  timeout: number
): Promise<void> {
  const said = await run(
    manager,
    ['--version'],
    dir,
    Math.min(timeout, 60_000),
    'report its version'
  );
  const major = /^v?(\d+)\.\d+\.\d+/mu.exec(said)?.[1];

  if (major !== undefined && Number(major) >= 2) {
    throw new CLIError(
      `yarn ${major} is the only package manager on PATH, and Yarn 2 and later is not supported: it is not the classic yarn these flags are for. Install npm (it comes with Node), pnpm or bun and try again.`
    );
  }
}

/**
 * Runs a package manager in `dir` and waits, refusing with what it said when it fails.
 *
 * @param manager - The one to run.
 * @param args - What it is asked.
 * @param dir - Where, which is the package.
 * @param timeout - How long it has, in milliseconds.
 * @param doing - What it is for, as a verb phrase the messages finish: "install the
 *   package's dependencies".
 * @param registry - A registry the caller named, put in the environment by `childEnv()`.
 * @returns Everything it printed that is still kept: the end of stdout and stderr.
 */
async function run(
  manager: Manager & { readonly path: string },
  args: readonly string[],
  dir: string,
  timeout: number,
  doing: string,
  registry?: string
): Promise<string> {
  const { spawn } = await import('node:child_process');

  for (const file of PROJECT_CONFIG) {
    rmSync(join(dir, file), { force: true, recursive: true });
  }

  // a `.cmd` is not something Windows can start without a shell, and node refuses
  // to try; the arguments are the fixed ones above, so nothing is read twice
  const shell = /\.(?:bat|cmd)$/iu.test(manager.path);
  // everywhere else the manager leads a process group of its own, so that what it
  // started goes with it: a timeout that ended the manager and left its children
  // running would say "stopped" over an install still writing to the directory
  // that is removed next. Windows ends the tree through `taskkill` instead
  const grouped = !shell && process.platform !== 'win32';
  let printed = '';

  // the end is what says why, so it is the beginning that goes
  const keep = (chunk: string): void => {
    printed = (printed + chunk).slice(-OUTPUT_MAX);
  };

  const ended = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      let child: ChildProcess;

      try {
        // through a shell the arguments are the fixed ones above, joined into the
        // command: an argument array with `shell` set is DEP0190 on current node.
        // `NoDefaultCurrentDirectoryInExePath` is cmd.exe's: without it a bare `node`
        // in a shim is looked for in the package's directory before `PATH`
        child = spawn(
          shell ? [`"${manager.path}"`, ...args].join(' ') : manager.path,
          shell ? [] : [...args],
          {
            cwd: dir,
            detached: grouped,
            env: childEnv(registry),
            shell: shell ? comspec() : false,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          }
        );
      } catch (error) {
        reject(
          new CLIError(
            `Could not run ${manager.name} to ${doing}: ${escapeControls((error as Error).message)}`
          )
        );

        return;
      }

      // once the group is known to be empty its number is nobody's: a pipe held by a child
      // that left the group keeps `close` waiting, and a number that is free can be taken
      let emptied = false;

      /** Signals the group, or the manager alone where there is none or it is already gone. */
      const end = (signal: NodeJS.Signals): void => {
        if (grouped && child.pid !== undefined && !emptied) {
          try {
            process.kill(-child.pid, signal);

            return;
          } catch (error) {
            // no such group: nothing in it is left, and it is not asked again
            emptied = (error as NodeJS.ErrnoException).code === 'ESRCH';
          }
        }

        child.kill(signal);
      };

      // a process group of its own is also a terminal's `^C` that does not reach it, and a
      // closed terminal's hangup: so what would have gone to it is passed on here, and the
      // default for the signal is put back, since this was only listening to see it off
      const signals: NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM'];
      const exiting = (): void => end('SIGKILL');
      const handlers = signals.map((signal) => {
        const handler = (): void => {
          end(signal);

          // somebody else listens: the host handles this signal, and carries on or stops as
          // it chooses. Every listener stays, so the next signal is passed on as well, and
          // `exiting` ends the group if the host then calls `process.exit()`
          if (process.listenerCount(signal) > 1) {
            return;
          }

          // nobody does: this listener was only there to see it off, so the default is put back
          releaseSignals();
          process.kill(process.pid, signal);
        };

        return [signal, handler] as const;
      });
      const releaseSignals = (): void => {
        for (const [signal, handler] of handlers) {
          process.off(signal, handler);
        }
      };
      const release = (): void => {
        releaseSignals();
        process.off('exit', exiting);
      };

      if (grouped) {
        for (const [signal, handler] of handlers) {
          process.on(signal, handler);
        }

        process.once('exit', exiting);
      }

      const timedOut = (leftRunning: boolean): CLIError =>
        failure(
          `${manager.name} took longer than ${Math.max(1, Math.round(timeout / 1000))} seconds to ${doing} and was stopped${leftRunning ? ', but something it started did not end' : ''}.`,
          printed
        );
      let stopped = false;
      // `taskkill` did not end the tree, so what is said of the stop is less
      let treeFailed = false;
      // after this the group's number is no longer ours to signal: nothing waits on it, and
      // a number that is free can be somebody else's
      let gaveUp = false;
      let escalate: NodeJS.Timeout | undefined;
      let giveUp: NodeJS.Timeout | undefined;
      const timer = setTimeout(() => {
        stopped = true;
        // on Windows the tree is ended with `taskkill`, since there is no group: through a
        // shell the child is `cmd.exe` and the manager is its child, which a kill of the
        // first leaves running, and a manager that is a program of its own has children
        // too. It is run by its full path, since a bare name is looked for in the working
        // directory and `PATH`; and only then is the child itself killed, because taskkill
        // finds the tree through it
        if (process.platform === 'win32' && child.pid !== undefined) {
          spawn(
            join(
              process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows',
              'System32',
              'taskkill.exe'
            ),
            ['/pid', String(child.pid), '/T', '/F'],
            { stdio: 'ignore', windowsHide: true }
          )
            .once('error', () => {
              treeFailed = true;
              child.kill();
            })
            .once('close', (code) => {
              treeFailed ||= code !== 0;
              child.kill();
            });
        } else {
          end('SIGTERM');
        }

        // `close` waits for the pipes, and a child that outlived the manager holds
        // them: what must not happen is the staging directory being removed while
        // something is still writing to it, so this waits for the exit, and only
        // gives up on it after a while
        escalate = setTimeout(() => end('SIGKILL'), 5000);
        escalate.unref();
        giveUp = setTimeout(() => {
          gaveUp = true;
          child.stdout?.destroy();
          child.stderr?.destroy();
          release();
          reject(timedOut(true));
        }, 10_000);
        giveUp.unref();
      }, timeout);

      child.stdout?.setEncoding('utf-8');
      child.stderr?.setEncoding('utf-8');
      child.stdout?.on('data', keep);
      child.stderr?.on('data', keep);
      child.once('error', (error) => {
        clearTimeout(timer);
        clearTimeout(escalate);
        clearTimeout(giveUp);
        release();
        reject(
          new CLIError(
            `Could not run ${manager.name} to ${doing}: ${escapeControls(error.message)}`
          )
        );
      });
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        clearTimeout(escalate);
        clearTimeout(giveUp);
        release();

        if (stopped) {
          // whatever in the group ignored the first signal, which is no longer anything
          // to wait for: the manager has gone, and so has the pipe
          if (grouped && !gaveUp) {
            end('SIGKILL');
          }

          reject(timedOut(treeFailed));
        } else {
          resolve({ code, signal });
        }
      });
    }
  );

  if (ended.code === 0) {
    return printed;
  }

  throw failure(
    `${manager.name} could not ${doing} (${ended.signal ? `stopped by ${ended.signal}` : `exit ${ended.code}`}).`,
    printed
  );
}

/**
 * Windows's command interpreter, by its path. Node would look for a bare `cmd.exe` on the
 * `PATH` it is given, and the child's `PATH` is the user's: in a worker thread, where
 * `process.env` is a copy that is not case-insensitive, node does not even find `ComSpec`
 * (found by the Windows jobs, whose test `PATH` holds the stubs and nothing else).
 */
function comspec(): string {
  return (
    process.env.ComSpec ??
    process.env.COMSPEC ??
    join(process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows', 'System32', 'cmd.exe')
  );
}

/** A refusal that says what the manager printed, which is the end of it and is escaped. */
function failure(message: string, printed: string): CLIError {
  const text = printed.trim();

  return new CLIError(
    message +
      (text
        ? `\n${text
            .split(/\r?\n/u)
            .map((line) => `  ${escapeControls(line)}`)
            .join('\n')}`
        : '') +
      '\n  Nothing was installed.'
  );
}

/**
 * Checks that a dependency came out as a directory **inside** the package.
 *
 * A manager can succeed and still leave one that does not survive the move into
 * the store: `file:../x` is a symbolic link to a path relative to where it was
 * installed, and npm writes `node_modules/x -> ../../x`. A link that stays inside
 * the package is fine -- pnpm's whole layout is made of them -- so it is where the
 * link *ends* that is asked.
 */
function assertInstalled(dir: string, name: string, manager: string): void {
  const at = join(dir, 'node_modules', name);

  if (!present(dir, name)) {
    throw new CLIError(
      `${manager} finished, and ${escapeControls(name)} is still not in the package's node_modules.`
    );
  }

  const outside = relative(realpathSync(dir), realpathSync(at));

  if (outside === '..' || outside.startsWith(`..${sep}`) || isAbsolute(outside)) {
    throw new CLIError(
      `The package depends on ${escapeControls(name)} through a link to somewhere outside itself, which a copy of the package would not keep. Depend on a published version, or a tarball.`
    );
  }
}

/**
 * Checks that **nothing** in `node_modules` is a link to outside the package.
 *
 * The check above is for the names `dependencies` lists, and a manager links more
 * than those: an `optionalDependencies` entry written `file:/x`, a name `overrides`
 * points elsewhere, and npm's own `workspaces` linking a directory a pattern like
 * `../*` matches (found in review). So the whole tree is read, once, without
 * following a link, and every link is asked where it ends -- a broken one included,
 * which ends nowhere.
 */
function assertContained(dir: string): void {
  const root = realpathSync(dir);
  const walk = (modules: string): void => {
    for (const entry of safeEntries(modules)) {
      const at = join(modules, entry.name);

      if (entry.isSymbolicLink()) {
        let end: string | undefined;

        try {
          end = relative(root, realpathSync(at));
        } catch {
          // a link to nothing
        }

        if (end === undefined || end === '..' || end.startsWith(`..${sep}`) || isAbsolute(end)) {
          throw new CLIError(
            `${escapeControls(relative(root, at))} in the package's node_modules is a link to somewhere outside it, which a copy of the package would not keep. Depend on published versions, or on a tarball.`
          );
        }
      } else if (entry.isDirectory()) {
        walk(at);
      }
    }
  };

  walk(join(root, 'node_modules'));
}

/** The entries of a directory, or none when it cannot be read. */
function safeEntries(at: string): Dirent[] {
  try {
    return readdirSync(at, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** One warning for the packages that declared an install script, or none. */
function warn(found: readonly string[]): readonly string[] {
  if (found.length === 0) {
    return [];
  }

  const shown = found.slice(0, NAMED).map(escapeControls).join(', ');
  const more = found.length > NAMED ? ` and ${found.length - NAMED} more` : '';

  return [
    `install scripts are never run, and ${found.length === 1 ? 'this dependency declares one' : 'these dependencies declare one'}: ${shown}${more}. The extension may not load.`,
  ];
}

/**
 * Which installed packages declare something that was not run.
 *
 * A `preinstall`, `install` or `postinstall` script, or a `binding.gyp`, which npm
 * builds with `node-gyp` when there is no `install` script. Found by reading
 * `node_modules` rather than asking the manager, so it is the same answer
 * whichever one ran: nested `node_modules` are walked, and so are pnpm's
 * `.pnpm` and bun's isolated `.bun`, where the packages really are and the top
 * level holds links to them.
 * A symbolic link is never followed, so a package is read once.
 *
 * @param dir - The package.
 * @returns `name@version`, sorted, once each.
 */
export function installScripts(dir: string): string[] {
  const found = new Set<string>();
  let scanned = 0;

  const check = (at: string, depth: number): void => {
    if (++scanned > SCANNED_MAX) {
      return;
    }

    let manifest: Record<string, unknown> | undefined;

    try {
      manifest = JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8')) as Record<
        string,
        unknown
      >;
    } catch {
      // not a package: a directory somebody put in node_modules
    }

    if (manifest !== undefined && typeof manifest === 'object' && manifest !== null) {
      const scripts = manifest.scripts;
      const declared =
        scripts !== null &&
        typeof scripts === 'object' &&
        ['preinstall', 'install', 'postinstall'].some(
          (key) => typeof (scripts as Record<string, unknown>)[key] === 'string'
        );

      if (declared || (manifest.gypfile !== false && existsSync(join(at, 'binding.gyp')))) {
        const name = typeof manifest.name === 'string' ? manifest.name : relative(dir, at);
        const version = typeof manifest.version === 'string' ? `@${manifest.version}` : '';

        found.add(`${name}${version}`);
      }
    }

    walk(join(at, 'node_modules'), depth + 1);
  };

  const walk = (modules: string, depth: number): void => {
    // a `node_modules` that is a link is not followed either
    if (depth > 12 || !isRealDirectory(modules)) {
      return;
    }

    let entries;

    try {
      entries = readdirSync(modules, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      // `isDirectory()` is false for a symbolic link, which is the point
      if (!entry.isDirectory() || entry.name === '.bin') {
        continue;
      }

      const at = join(modules, entry.name);

      if (entry.name === '.pnpm' || entry.name === '.bun') {
        for (const store of safeList(at)) {
          // a link in a store is not followed, here as everywhere in this scan
          if (isRealDirectory(join(at, store))) {
            walk(join(at, store, 'node_modules'), depth + 1);
          }
        }
      } else if (entry.name.startsWith('@')) {
        for (const child of safeList(at)) {
          if (isRealDirectory(join(at, child))) {
            check(join(at, child), depth);
          }
        }
      } else if (!entry.name.startsWith('.')) {
        check(at, depth);
      }
    }
  };

  walk(join(dir, 'node_modules'), 0);

  return [...found].sort();
}

/** The names in a directory, or none when it cannot be read. */
function safeList(at: string): string[] {
  try {
    return readdirSync(at);
  } catch {
    return [];
  }
}

/** A directory that is not a link to one. */
function isRealDirectory(at: string): boolean {
  try {
    return lstatSync(at).isDirectory();
  } catch {
    return false;
  }
}
