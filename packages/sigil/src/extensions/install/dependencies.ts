/**
 * An extension's dependencies: found, installed by a package manager, and checked.
 *
 * A package that is not built -- an npm package with a `bin`, say -- names what it
 * needs in `dependencies` and expects somebody to fetch it. This is that step, run
 * in the directory an install has just extracted and before anything is moved into
 * the store, so a failure leaves nothing behind.
 */

import type { OutputStream } from '../../terminal/index.js';
import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { which } from '../../which.js';
import { redactGitUrl, urlFragment } from './download.js';
import type { Manifest } from './package.js';
import { registryFor } from './registry.js';
import type { ChildProcess } from 'node:child_process';
import type { Dirent } from 'node:fs';
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

/** The package managers that are tried, in order: npm ships with node. */
interface Manager {
  /** What it is called on `PATH`. */
  readonly name: string;
  /** What it is asked, which is the same things in each one's own spelling. */
  readonly args: readonly string[];
  /**
   * What lets the install scripts run once `--ignore-scripts` is taken away: what a manager
   * needs that does not run them by default (pnpm refuses an install that ignored a build),
   * and what overrides a setting of the user's that says not to (SIG-1059).
   */
  readonly allow?: readonly string[];
  /** Files the second install is given, for a manager whose override is a file. */
  readonly allowFiles?: Readonly<Record<string, string>>;
  /** What the second install's environment says instead of the user's. */
  readonly allowEnv?: Readonly<Record<string, string>>;
  /**
   * What it is asked to say whether the user's own configuration turns scripts off, for a
   * manager with no override to give: the answer is `true` when it does.
   */
  readonly asksScripts?: readonly string[];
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
    // a user's own `ignore-scripts=true` would otherwise make the second install a copy of the first
    allow: ['--ignore-scripts=false'],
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
    allow: [
      // pnpm 10 and later builds nothing it was not told to, and fails the install over it
      '--config.dangerously-allow-all-builds=true',
      // and a user's own `ignoreScripts` -- pnpm 12 reads it from `config.yaml` and from
      // `pnpm_config_ignore_scripts`, and not from `.npmrc` -- is beaten by the command line
      '--config.ignore-scripts=false',
    ],
    name: 'pnpm',
  },
  {
    // the project's `bunfig.toml` beats the user's `bunfig.toml` and `.npmrc`, and the
    // environment beats the project's; there is no flag that turns scripts back on
    allowEnv: { npm_config_ignore_scripts: 'false' },
    allowFiles: { 'bunfig.toml': '[install]\nignoreScripts = false\n' },
    args: ['install', '--production', '--omit=peer', '--ignore-scripts', '--no-save'],
    name: 'bun',
  },
  {
    // Yarn 1 reads `ignore-scripts` from `.yarnrc` and `.npmrc` and the environment and was
    // not run here: no override is known, so what is asked is whether it is set
    args: ['install', '--production', '--ignore-scripts', '--no-lockfile', '--non-interactive'],
    asksScripts: ['config', 'get', 'ignore-scripts'],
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

/** How many `node_modules` below one another the scan goes. */
const DEPTH_MAX = 12;

/**
 * A dependency that is not a version of a published package: a git repository, in any of
 * the spellings a manager reads, or an address. A manager runs a git dependency's
 * `prepare` -- after installing its `devDependencies`, whose scripts run too -- and a
 * host's archive of a repository (`https://github.com/.../tarball/...`) is a URL that may be
 * one, which the address does not say. A `file:` spec is not here: a directory is refused as a link, and a tarball is
 * unpacked and not prepared.
 */
const REMOTE_SPEC =
  /^(?:git(?:\+[a-z]+)?:|ssh:|github:|gitlab:|bitbucket:|gist:|sourcehut:|https?:|[^\s@/]+@[^\s/:]+:|[A-Za-z0-9_-][\w.-]*\/[\w.-]+(?:#.*)?$)/iu;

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
 * Nothing the packages declare is run, unless `allowScripts` says so. What that costs is a
 * dependency that needs its install script to work -- a native addon -- and the answer is
 * the warning that comes back: named, not refused, because a package can list one that its
 * extension never loads.
 *
 * `allowScripts` is the opt-in, and it is two steps rather than one so that the packages
 * are **named before any of their code runs**: the install above is made first, with the
 * scripts off, the packages that declare one are read out of `node_modules` and handed to
 * `onScripts`, and then what that install added to `node_modules` is removed -- what the
 * package shipped there is kept -- and the install is made again with the
 * scripts on. A package that declares none costs nothing: the second step is skipped.
 * The second install runs against a manifest with its own `scripts` taken out, because
 * what is opted into is the *dependencies'* scripts and a manager running the root
 * package's `prepare` would run what its publisher meant for a checkout.
 *
 * `.npmrc`, a private registry and a proxy are the package manager's own to read,
 * which is a reason to use one: what comes out of this function is whatever
 * `npm install` would have done in that directory -- with the one exception of
 * `options.registry`, which is passed to it.
 *
 * While it runs, `options.progress` -- a stream, when it is a terminal -- shows a spinner,
 * which is stopped on every way out: the end, a failure, a timeout, and a signal.
 *
 * @param dir - The extracted package.
 * @param manifest - Its manifest.
 * @param options - `registry` is a registry the caller named, which the manager is told of
 *   for both installs and is read as `registryFor()` reads the option; without one the
 *   manager's own configuration decides. `timeout` for each package manager run;
 *   `allowScripts` to run the dependencies' install scripts, after `onScripts` has been
 *   told which; `progress`, a stream a spinner may be drawn on, which draws nothing unless
 *   it is a terminal.
 * @returns Warnings for the caller to show, which is empty when there is nothing to say.
 * @throws A `CLIError` for a dependency whose name is not one, when no package
 *   manager is on `PATH`, when the only one is Yarn 2 or later, when one fails (with
 *   what it printed), and when a dependency came out as a link to somewhere outside the package.
 */
export async function installDependencies(
  dir: string,
  manifest: Manifest,
  options: DependencyOptions = {}
): Promise<readonly string[]> {
  const names = dependencyNames(manifest);

  if (names.every((name) => present(dir, name))) {
    return [];
  }

  // read here and not earlier: a registry that nothing is going to use is not one to refuse
  const registry = options.registry === undefined ? undefined : registryFor('', options.registry);
  const manager = await findManager();
  const timeout = options.timeout ?? TIMEOUT;

  // what the package shipped in its own node_modules -- `bundleDependencies` -- which is
  // the publisher's and is kept when the second install starts again from nothing
  const shipped = options.allowScripts === true ? moduleEntries(dir) : new Set<string>();
  const progress = await startProgress(options.progress);

  try {
    progress?.begin("Installing the package's dependencies");

    if (manager.name === 'yarn') {
      await assertClassicYarn(manager, dir, timeout, progress);
    }

    await run(manager, manager.args, dir, timeout, "install the package's dependencies", progress, {
      registry,
    });
    verify(dir, names, manager.name);

    const { found, incomplete, remote } = scan(dir, options.scanLimits);
    const named = [...found.keys()].sort();

    if (options.allowScripts !== true) {
      return warn(named, incomplete);
    }

    // nothing is known to run, and nothing is unknown: the second install would be a copy
    // of the first
    if (found.size === 0 && incomplete === undefined) {
      return [];
    }

    // a git dependency's `prepare` runs whether or not anything else declares a script, and
    // is not one the scan can name: it is in the checkout, which is not installed yet
    if (remote.length > 0) {
      throw refuseRemote(remote);
    }

    // a manager with no override to give is asked whether the user's setting stands in the way
    if (manager.asksScripts !== undefined) {
      // a manager that cannot say is the install as it was: no override was claimed
      const said = await run(
        manager,
        manager.asksScripts,
        dir,
        Math.min(timeout, 60_000),
        'report whether it runs scripts',
        progress
      ).catch(() => '');

      if (/^\s*true\s*$/mu.test(said)) {
        return [noOverride(manager.name, named, incomplete)];
      }
    }

    // named before it runs: the line is the user's one chance to see what they opted into,
    // and a spinner that went on drawing would write over it
    progress?.pause();
    options.onScripts?.(named, incomplete);
    removeAddedModules(dir, shipped);
    progress?.begin("Running the dependencies' install scripts");

    const trusted = [...found.values()].filter((name): name is string => name !== undefined);

    await withDependenciesOnly(
      dir,
      manager.name === 'bun' ? trusted : [],
      Object.keys(manager.allowFiles ?? {}),
      () =>
        run(
          manager,
          [...manager.args.filter((arg) => arg !== '--ignore-scripts'), ...(manager.allow ?? [])],
          dir,
          timeout,
          "run the dependencies' install scripts",
          progress,
          { env: manager.allowEnv, files: manager.allowFiles, registry }
        )
    );
    // a script can leave anything behind, links included
    verify(dir, names, manager.name);

    return [];
  } finally {
    progress?.end();
  }
}

/**
 * The entries of a package's `node_modules`, a scope's packages named `@scope/name`.
 *
 * @param dir - The package.
 * @returns Each entry's path under `node_modules`, `/`-separated; none when there is none.
 */
function moduleEntries(dir: string): Set<string> {
  const entries = new Set<string>();
  const modules = join(dir, 'node_modules');

  for (const name of safeList(modules)) {
    if (name.startsWith('@') && isRealDirectory(join(modules, name))) {
      for (const scoped of safeList(join(modules, name))) {
        entries.add(`${name}/${scoped}`);
      }
    } else {
      entries.add(name);
    }
  }

  return entries;
}

/**
 * Removes what the first install put in `node_modules` and keeps what the package shipped.
 *
 * A package that bundles some of its dependencies and not others still goes through the
 * install, and removing the whole directory had the second install fetch the bundled ones
 * from the registry: one that was never published fails, and one the publisher patched is
 * replaced by the registry's. The entries are compared at the top level and one level into
 * a scope, which is where a package manager puts a package.
 *
 * @param dir - The package.
 * @param shipped - `moduleEntries()` before the first install.
 */
function removeAddedModules(dir: string, shipped: ReadonlySet<string>): void {
  const modules = join(dir, 'node_modules');

  if (shipped.size === 0) {
    rmSync(modules, { force: true, recursive: true });
    return;
  }

  for (const entry of moduleEntries(dir)) {
    if (!shipped.has(entry)) {
      rmSync(join(modules, ...entry.split('/')), { force: true, recursive: true });
    }
  }

  for (const name of safeList(modules)) {
    if (name.startsWith('@') && safeList(join(modules, name)).length === 0) {
      rmSync(join(modules, name), { force: true, recursive: true });
    }
  }
}

/** What `installDependencies()` may be told. */
export interface DependencyOptions {
  /** A registry the caller named, which the package manager is told of. */
  readonly registry?: string | undefined;
  /** Run the dependencies' install scripts, which are otherwise never run. */
  readonly allowScripts?: boolean;
  /**
   * Told, once, which packages' scripts are about to run, before any of them does. The
   * second argument says what the list leaves out when the scan was cut short, as a phrase
   * that finishes "the list is incomplete:", and is absent when it did not.
   */
  readonly onScripts?: (packages: readonly string[], incomplete?: string) => void;
  /** How far the scan goes, which is only ever narrowed by a test. */
  readonly scanLimits?: ScanLimits;
  /** Where a spinner may be drawn. A stream that is not a terminal gets nothing. */
  readonly progress?: OutputStream;
  /** How long each package manager has, in milliseconds. */
  readonly timeout?: number;
}

/** A spinner that can be paused and is ended for good, which is what every way out does. */
interface Progress {
  begin(text: string): void;
  end(): void;
  pause(): void;
}

/**
 * A spinner on `stream`, if `stream` is a terminal, and nothing if it is not.
 *
 * The terminal it draws on is given a process that holds nothing: `run()` listens for the
 * signals and for `exit` while a manager is running, and has to end the spinner **before**
 * it decides whether to re-raise the signal, and a second set of listeners that restored
 * the screen in an order of their own would make that decision depend on which was
 * attached first. Both are loaded when there is a terminal to draw on, so a piped install
 * has not imported a renderer.
 */
async function startProgress(stream: OutputStream | undefined): Promise<Progress | undefined> {
  if (stream === undefined || stream.isTTY !== true) {
    return undefined;
  }

  const [{ createTerminal }, { createSpinner }] = await Promise.all([
    import('../../terminal/index.js'),
    import('../../components/spinner.js'),
  ]);
  const terminal = createTerminal({
    proc: { on: () => undefined, removeListener: () => undefined },
    stderr: stream,
    stdin: { isTTY: false },
    stdout: stream,
  });
  const spinner = createSpinner({ terminal });
  let ended = false;

  return {
    begin: (text) => {
      if (!ended) {
        spinner.start(text);
      }
    },
    end: () => {
      ended = true;
      spinner.stop();
      // takes off the `error` guard the terminal put on the stream, which nothing else will
      terminal.restore();
    },
    pause: () => spinner.stop(),
  };
}

/** Checks every dependency came out, and that nothing in the tree is a link out of the package. */
function verify(dir: string, names: readonly string[], manager: string): void {
  for (const name of names) {
    assertInstalled(dir, name, manager);
  }

  assertContained(dir);
}

/**
 * Runs `fn` against a `package.json` with no `scripts`, and puts the file back as it was.
 *
 * The scripts that may run are the dependencies', and a manager running an install in a
 * directory runs the root package's own too, and those of its workspaces. `trusted` is bun's spelling of the opt-in: it
 * runs a dependency's scripts only if the root manifest names it. `files` are the names of
 * what `run()` is given to write beside it, which are taken away again.
 */
async function withDependenciesOnly(
  dir: string,
  trusted: readonly string[],
  files: readonly string[],
  fn: () => Promise<unknown>
): Promise<void> {
  const at = join(dir, 'package.json');
  // bytes, so that what is put back is what was there even where it is not valid UTF-8
  const original = readFileSync(at);
  let parsed: unknown;

  try {
    parsed = JSON.parse(original.toString('utf-8').replace(/^\uFEFF/u, ''));
  } catch {
    throw new CLIError("The package's package.json could not be read again to run its scripts.");
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CLIError("The package's package.json could not be read again to run its scripts.");
  }

  const edited: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };

  delete edited.scripts;
  // npm runs `node-gyp rebuild` as the default `install` of any package with a
  // `binding.gyp` and no install script, the root included, and the scan never names it
  edited.gypfile = false;
  // a workspace is a package of the extension's own that the manager links into `node_modules`
  // and runs the scripts of, and the scan never follows a link to name it
  delete edited.workspaces;

  if (trusted.length > 0) {
    edited.trustedDependencies = [...trusted];
  }

  writeFileSync(at, JSON.stringify(edited));

  try {
    await fn();
  } finally {
    writeFileSync(at, original);

    // what the second install was given besides, which is not part of the package
    for (const file of files) {
      rmSync(join(dir, file), { force: true });
    }
  }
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
function childEnv(
  registry: string | undefined,
  set: Readonly<Record<string, string>> = {}
): NodeJS.ProcessEnv {
  // a name in `set` is matched without regard to case, on every platform: Windows has
  // none, and a manager that reads `NPM_CONFIG_IGNORE_SCRIPTS` as well as the lower-case
  // spelling would otherwise be left the user's value beside ours
  const wanted = new Set(Object.keys(set).map((key) => key.toLowerCase()));
  const env: NodeJS.ProcessEnv = {};

  for (const [key, value] of Object.entries(process.env)) {
    const replaced =
      wanted.has(key.toLowerCase()) ||
      (registry !== undefined &&
        /^(?:(?:npm|pnpm|bun)_config_registry|yarn_registry|yarn_npm_registry_server)$/i.test(key));

    if (!replaced) {
      env[key] = value;
    }
  }

  if (registry !== undefined) {
    // npm writes its own with a trailing slash, and a path is a prefix
    env.npm_config_registry = `${registry}/`;
    env.pnpm_config_registry = `${registry}/`;
  }

  // cmd.exe's: without it a bare `node` in a shim is looked for in the package's directory
  // before `PATH`
  return { ...env, ...set, NoDefaultCurrentDirectoryInExePath: '1' };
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
  timeout: number,
  progress?: Progress
): Promise<void> {
  const said = await run(
    manager,
    ['--version'],
    dir,
    Math.min(timeout, 60_000),
    'report its version',
    progress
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
 * @param progress - The spinner, which is ended if a signal or `exit` ends the run.
 * @param given - What it is given besides: environment variables that replace the user's,
 *   files written beside the package after the publisher's configuration is removed, and
 *   a registry the caller named, put in the environment by `childEnv()`.
 * @returns Everything it printed that is still kept: the end of stdout and stderr.
 */
async function run(
  manager: Manager & { readonly path: string },
  args: readonly string[],
  dir: string,
  timeout: number,
  doing: string,
  progress?: Progress,
  given: {
    env?: Readonly<Record<string, string>>;
    files?: Readonly<Record<string, string>>;
    registry?: string | undefined;
  } = {}
): Promise<string> {
  const { spawn } = await import('node:child_process');

  for (const file of PROJECT_CONFIG) {
    rmSync(join(dir, file), { force: true, recursive: true });
  }

  for (const [file, content] of Object.entries(given.files ?? {})) {
    writeFileSync(join(dir, file), content);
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
            env: childEnv(given.registry, given.env),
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
      // default for the signal is put back, since this was only listening to see it off.
      // Ctrl-backslash is `SIGQUIT` (SIG-1063), and Windows has no such signal
      const signals: NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM'];

      if (process.platform !== 'win32') {
        signals.push('SIGQUIT');
      }

      const exiting = (): void => {
        progress?.end();
        end('SIGKILL');
      };
      const handlers = signals.map((signal) => {
        const handler = (): void => {
          // before anything else, since what follows may be the process ending: the cursor
          // and the line are the terminal's, and a spinner is not a reason to leave them
          progress?.end();
          end(signal);

          // a group stopped with Ctrl-Z holds the signal until it is continued, and a shell's
          // `kill %1` sends one and then `SIGCONT`: the process re-raising it below would be
          // gone before `resume` ran, and the group would stay stopped for good (found in review)
          if (grouped) {
            end('SIGCONT');
          }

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
      // Ctrl-Z (SIG-1070). The terminal stops its foreground group, and the manager is not in it,
      // so the installer stopped and the manager ran on until a `fg` resumed an installer that
      // had never waited. It is `SIGSTOP` the manager's group is sent and not `SIGTSTP`: a group
      // of its own is an orphaned one -- the installer is in another session -- and the kernel
      // discards a `SIGTSTP` whose default action is to stop an orphaned group (measured on
      // macOS: `Ss` after `SIGTSTP`, `Ts` after `SIGSTOP`). The installer then stops itself with
      // the one that cannot be caught, because listening for `SIGTSTP` took the default away
      const suspend = (): void => {
        // a host that listens for it has its own idea of Ctrl-Z, and what that does to a
        // manager it did not start is its to say: it may carry on, which a stop must not prevent
        if (process.listenerCount('SIGTSTP') > 1) {
          return;
        }

        // the line is the terminal's, and the shell prints its prompt over it
        progress?.pause();
        end('SIGSTOP');
        process.kill(process.pid, 'SIGSTOP');
      };
      // `fg`, or anything else that continues the installer: the group follows. A group that was
      // not stopped is not harmed by it
      const resume = (): void => end('SIGCONT');
      const release = (): void => {
        releaseSignals();
        process.off('exit', exiting);

        if (grouped) {
          process.off('SIGTSTP', suspend);
          process.off('SIGCONT', resume);
        }
      };

      // a manager with no group of its own still has a spinner to put away, and Windows ends a
      // process on `^C` without asking anything else to restore the cursor
      if (grouped || progress !== undefined) {
        for (const [signal, handler] of handlers) {
          process.on(signal, handler);
        }

        process.once('exit', exiting);
      }

      // `grouped` is never so on Windows, which has neither signal
      if (grouped) {
        process.on('SIGTSTP', suspend);
        process.on('SIGCONT', resume);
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

/**
 * One warning for the packages that declared an install script, or none.
 *
 * A scan that was cut short says so, which is the case where the list is the whole of what
 * could be said and is not the whole of what there is.
 */
function warn(found: readonly string[], incomplete: string | undefined): readonly string[] {
  const limit = incompleteNote(incomplete);

  if (found.length === 0) {
    return incomplete === undefined
      ? []
      : [
          `install scripts were not run, and the scan for dependencies that declare one was cut short: ${incomplete}. Some may not be named.`,
        ];
  }

  const shown = found.slice(0, NAMED).map(escapeControls).join(', ');
  const more = found.length > NAMED ? ` and ${found.length - NAMED} more` : '';

  return [
    `install scripts were not run, and ${found.length === 1 ? 'this dependency declares one' : 'these dependencies declare one'}: ${shown}${more}. The extension may not load. Install it again with --allow-scripts to run ${found.length === 1 ? 'it' : 'them'}.${limit}`,
  ];
}

/** The sentence that says a list of packages is not all of them, when the scan was cut short. */
function incompleteNote(incomplete: string | undefined): string {
  return incomplete === undefined ? '' : ` The list is incomplete: ${incomplete}.`;
}

/**
 * A spec as it may be printed: `redactGitUrl()`'s, and nothing past the scheme when it has a
 * credential in a form that function does not read -- `github:user:token@owner/repo`,
 * `https:token@host/x`, which npm reads as a repository and an address and which have no `//`.
 *
 * The ref is kept (SIG-1070): `redactGitUrl()` reads a fragment as `#…`, which is right for the
 * record and for a line that only has to say there was one, and wrong for a refusal that sends
 * the reader to a repository without saying which branch, tag or commit. It is added here
 * rather than there, since that function is shared and a ref is not a secret in the places it
 * serves. A spec cut at its scheme above says nothing past it, the ref included: where the
 * credential has no `//` there is no telling which `#` is the fragment's.
 */
function shownSpec(spec: string): string {
  const at = spec.indexOf('@');
  const colon = spec.indexOf(':');

  // decided by how the spec **starts**: a `://` further on, in a ref, says nothing about
  // whether the `@` before it was an authority's
  if (!/^[a-z][a-z0-9+.-]*:[/\\]/iu.test(spec) && colon !== -1 && at > colon) {
    return `${spec.slice(0, colon)}:…`;
  }

  const redacted = redactGitUrl(spec);
  const ref = urlFragment(spec);

  // a `?` in a fragment is read as a query by whoever wrote it: it is cut there, as one would be
  return ref !== undefined && redacted.endsWith('#…')
    ? `${redacted.slice(0, -1)}${ref.replace(/\?[\s\S]*$/u, '?…')}`
    : redacted;
}

/** The refusal for a tree with a git or URL dependency in it, naming them. */
function refuseRemote(remote: readonly Remote[]): CLIError {
  const shown = remote
    .slice(0, NAMED)
    .map(
      ({ by, name, spec }) =>
        `${escapeControls(name)} from ${escapeControls(shownSpec(spec))}, listed by ${escapeControls(by)}`
    )
    .join('; ');
  const more = remote.length > NAMED ? ` and ${remote.length - NAMED} more` : '';

  return new CLIError(
    `--allow-scripts cannot be used here: ${shown}${more}. npm, pnpm and yarn run a dependency from git through its \`prepare\` script, after installing its devDependencies and running theirs, and none of that can be named before it runs. Install without --allow-scripts, or depend on published versions.\n  Nothing was installed.`
  );
}

/** What is said when a manager's own setting turns scripts off and nothing can turn them on. */
function noOverride(
  manager: string,
  found: readonly string[],
  incomplete: string | undefined
): string {
  const named =
    found.length === 0
      ? ''
      : ` These declare one: ${found.slice(0, NAMED).map(escapeControls).join(', ')}${found.length > NAMED ? ` and ${found.length - NAMED} more` : ''}.`;
  const limit = incompleteNote(incomplete);

  return `install scripts were not run: ${manager} is set to ignore them (ignore-scripts, in a .yarnrc, a .npmrc or the environment), and --allow-scripts has no way to turn that off for ${manager}. Remove the setting for this install, or use npm, pnpm or bun.${named}${limit}`;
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
  return [...scan(dir).found.keys()].sort();
}

/** A dependency that comes from git or an address, and who listed it. */
interface Remote {
  /** Who lists it: a package as `name@version`, or the extension. */
  readonly by: string;
  readonly name: string;
  readonly spec: string;
}

/** How far `scan()` goes before it stops, and says so. */
export interface ScanLimits {
  /** The deepest `node_modules` below another that is read. */
  readonly depth?: number;
  /** The most packages read. */
  readonly packages?: number;
}

/** What `scan()` found. */
interface Scanned {
  /** `name@version` of each package with something that was not run, and its own name when it has one. */
  readonly found: Map<string, string | undefined>;
  /** What was not read, as a phrase, when a limit was reached; absent when everything was. */
  readonly incomplete: string | undefined;
  /** The dependencies in the tree that come from git or an address. */
  readonly remote: readonly Remote[];
}

/**
 * The dependencies a manifest lists that are not published packages.
 *
 * `dependencies` and `optionalDependencies` are what a manager installs for a package that is
 * itself a dependency; the extension's own are also asked about `overrides`, `resolutions`
 * and `pnpm.overrides`, which can swap a published package for a repository.
 */
function remoteIn(manifest: Record<string, unknown>, by: string, root: boolean): Remote[] {
  const found: Remote[] = [];
  const read = (from: unknown, owner: string, name: string | undefined): void => {
    if (typeof from === 'string') {
      if (name !== undefined && REMOTE_SPEC.test(from.trim())) {
        found.push({ by: owner, name, spec: from.trim() });
      }
    } else if (from !== null && typeof from === 'object' && !Array.isArray(from)) {
      for (const [key, value] of Object.entries(from)) {
        // an override's `.` key is the package that holds the object
        read(value, owner, key === '.' ? name : key);
      }
    }
  };

  read(manifest.dependencies, by, undefined);
  read(manifest.optionalDependencies, by, undefined);

  if (root) {
    read(manifest.overrides, `${by}'s overrides`, undefined);
    read(manifest.resolutions, `${by}'s resolutions`, undefined);

    const pnpm = manifest.pnpm;

    if (pnpm !== null && typeof pnpm === 'object') {
      read((pnpm as Record<string, unknown>).overrides, `${by}'s pnpm overrides`, undefined);
    }
  }

  return found;
}

/** The manifest at `at`, or nothing when it is not one. */
function readPackage(at: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8'));

    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    // not a package: a directory somebody put in node_modules
    return undefined;
  }
}

/**
 * What `installScripts()` found, and what else the walk learned: the git and address
 * dependencies in the tree, and whether a limit ended it early.
 */
function scan(dir: string, limits: ScanLimits = {}): Scanned {
  const maxPackages = limits.packages ?? SCANNED_MAX;
  const maxDepth = limits.depth ?? DEPTH_MAX;
  const found = new Map<string, string | undefined>();
  const remote: Remote[] = [];
  let scanned = 0;
  let cutPackages = false;
  let cutDepth = false;

  const own = readPackage(dir);

  if (own !== undefined) {
    remote.push(...remoteIn(own, 'the extension', true));
  }

  const check = (at: string, depth: number): void => {
    if (++scanned > maxPackages) {
      cutPackages = true;

      return;
    }

    const manifest = readPackage(at);

    if (manifest !== undefined) {
      const scripts = manifest.scripts;
      const declared =
        scripts !== null &&
        typeof scripts === 'object' &&
        ['preinstall', 'install', 'postinstall'].some(
          (key) => typeof (scripts as Record<string, unknown>)[key] === 'string'
        );
      const name = typeof manifest.name === 'string' ? manifest.name : relative(dir, at);
      const version = typeof manifest.version === 'string' ? `@${manifest.version}` : '';

      if (declared || (manifest.gypfile !== false && existsSync(join(at, 'binding.gyp')))) {
        found.set(
          `${name}${version}`,
          typeof manifest.name === 'string' ? manifest.name : undefined
        );
      }

      remote.push(...remoteIn(manifest, `${name}${version}`, false));
    }

    walk(join(at, 'node_modules'), depth + 1);
  };

  const walk = (modules: string, depth: number): void => {
    // a `node_modules` that is a link is not followed either
    if (cutPackages || !isRealDirectory(modules)) {
      return;
    }

    let entries;

    try {
      entries = readdirSync(modules, { withFileTypes: true });
    } catch {
      return;
    }

    if (depth > maxDepth) {
      cutDepth ||= entries.some((entry) => entry.isDirectory() && !entry.name.startsWith('.'));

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

  const cut = [
    ...(cutPackages ? [`only the first ${maxPackages} packages were read`] : []),
    ...(cutDepth ? [`packages more than ${maxDepth} levels deep were not read`] : []),
  ];

  return { found, incomplete: cut.length === 0 ? undefined : cut.join(' and '), remote };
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
