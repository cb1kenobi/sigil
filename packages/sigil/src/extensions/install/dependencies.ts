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
import { comspec, processIsGone, system32, which } from '../../which.js';
import { redactGitUrl, urlFragment } from './download.js';
import { track } from './live.js';
import type { Manifest } from './package.js';
import { registryFor } from './registry.js';
import type { ChildProcess, spawn as spawnProcess } from 'node:child_process';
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

/** The file the second yarn install is pointed at with `--use-yarnrc`, written beside the manifest and taken away again. */
const YARN_SCRIPTS_FILE = '.sigil-scripts-yarnrc';

/** What it says: every spelling a `.yarnrc` can turn scripts off with, turned on (SIG-1075). */
const YARN_SCRIPTS_RC =
  'ignore-scripts false\n--ignore-scripts false\n--install.ignore-scripts false\n';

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
    allow: [
      // a user's own `ignore-scripts=true` would otherwise make the second install a copy of the first
      '--ignore-scripts=false',
      // and npm 11.16 and later run a dependency's script only if `allow-scripts` names it, which
      // `--allow-scripts` cannot on a project install (EALLOWSCRIPTS) and which a user's own
      // `allow-scripts` or `strict-allow-scripts` would otherwise decide (SIG-1262). Earlier
      // npm reads it as a flag it has no use for, at worst with a warning the install's log level hides
      '--dangerously-allow-all-scripts',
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
    // Yarn 1 reads `ignore-scripts` from a `.yarnrc` -- as `ignore-scripts true`, or as the
    // command line's default, `--ignore-scripts true` and `--install.ignore-scripts true` -- and
    // from `yarn_ignore_scripts`, and from nothing that npm reads (measured, SIG-1075). It has no
    // flag that turns scripts on (`--ignore-scripts=false` is an install of a package called
    // `false`), and the only thing that beats every one of those at once is the environment
    // variable *and* a `.yarnrc` it is pointed at, written with all three spellings
    allow: ['--use-yarnrc', YARN_SCRIPTS_FILE],
    allowEnv: { yarn_ignore_scripts: 'false' },
    allowFiles: { [YARN_SCRIPTS_FILE]: YARN_SCRIPTS_RC },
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
  // the file the second yarn install is pointed at is ours to write, whatever the package shipped
  YARN_SCRIPTS_FILE,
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
 *   what it printed), when a dependency came out as a link to somewhere outside the package, and
 *   when the package could not be put back as it was shipped after its scripts ran (SIG-1125).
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
    await progress?.close();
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

/**
 * A spinner that can be paused, drawn again, and is ended for good, which is what every way
 * out does.
 */
interface Progress {
  begin(text: string): void;
  /** Ends it, and lets go of the signals and `exit`: what the install does when it is over. */
  close(): Promise<void>;
  end(): void;
  pause(): void;
  /** Draws what was paused again: the line a stop with Ctrl-Z put away (SIG-1078). */
  resume(): void;
}

/**
 * A spinner on `stream`, if `stream` is a terminal, and nothing if it is not.
 *
 * The terminal it draws on is given a process that holds nothing: what listens for the
 * signals is `live.ts`, which has to end the spinner **before** it decides whether to
 * re-raise the signal, and a second set of listeners that restored the screen in an order
 * of their own would make that decision depend on which was attached first.
 *
 * The spinner is tracked there, and listens for `exit`, from before it is first drawn until
 * `close()`, and not only while a manager runs: it is on the screen, with the cursor hidden,
 * while the next one is being started and while the tree is verified and scanned, and a
 * `SIGTERM` then left the cursor hidden (SIG-1444).
 *
 * Both are loaded when there is a terminal to draw on, so a piped install has not imported
 * a renderer.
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
  // what is on the line, and whether it was put away and is owed: a spinner that was never
  // drawn, or was ended, is not drawn by a `SIGCONT`
  let shown: string | undefined;
  let paused = false;

  const end = (): void => {
    ended = true;
    spinner.stop();
    // takes off the `error` guard the terminal put on the stream, which nothing else will
    terminal.restore();
  };
  const pause = (): void => {
    paused = shown !== undefined;
    spinner.stop();
  };
  const resume = (): void => {
    if (paused && !ended && shown !== undefined) {
      paused = false;
      spinner.start(shown);
    }
  };
  // there is no manager of its own to signal. `finish` must not untrack: the signal's
  // listener would be gone before `live.ts` counted the listeners to see whether a host has one
  const untrack = track({
    end: () => {},
    finish: end,
    grouped: false,
    hold: pause,
    unhold: resume,
  });

  process.once('exit', end);

  return {
    begin: (text) => {
      if (!ended) {
        shown = text;
        paused = false;
        spinner.start(text);
      }
    },
    close: async () => {
      try {
        end();
        // a signal that came during a synchronous stretch has been caught and not yet handed to
        // its listener, and one that is taken off first loses it: the install would carry on
        // over a `^C`. Two turns, since a `setImmediate` set from the loop's poll phase runs
        // before the loop has polled again
        await new Promise((done) => setImmediate(() => setImmediate(done)));
      } finally {
        // a stream that throws as the spinner is erased must not leave the listeners on
        untrack();
        process.off('exit', end);
      }
    },
    end,
    pause,
    resume,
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
 *
 * A failure to put them back is the install's when `fn` succeeded, and is dropped when `fn` threw,
 * so that the manager's own error is what is reported (SIG-1125).
 *
 * @throws A `CLIError` when `fn` succeeded and the manifest or a file it was given could not be put
 *   back; otherwise whatever `fn` threw.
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

  /**
   * Puts the manifest back and takes away what the second install was given besides, which is
   * not part of the package. Every step is tried whatever the one before it did, and the first
   * failure is thrown.
   */
  const putBack = (): void => {
    const failures: unknown[] = [];

    try {
      writeFileSync(at, original);
    } catch (error) {
      failures.push(error);
    }

    for (const file of files) {
      try {
        rmSync(join(dir, file), { force: true, maxRetries: 5, retryDelay: 100 });
      } catch (error) {
        failures.push(error);
      }
    }

    if (failures.length > 0) {
      throw failures[0];
    }
  };

  try {
    await fn();
  } catch (error) {
    // the install's own failure is what the caller is told (SIG-1125), and the directory is
    // discarded whole with it, so what could not be put back goes with it
    try {
      putBack();
    } catch {
      // never over `error`
    }

    throw error;
  }

  // nothing failed, so the directory is what becomes the extension, and one that is not
  // what the publisher shipped -- no `scripts`, or a `bunfig.toml` that turns them on -- is
  // reported rather than installed
  try {
    putBack();
  } catch (error) {
    const { code } = error as { code?: unknown };

    throw new CLIError(
      `The package could not be put back as it was shipped after its dependencies' install scripts ran (${typeof code === 'string' ? escapeControls(code) : 'an error'}), so nothing was installed.`,
      { cause: error }
    );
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
    const path = await which(manager.name, { excludeCwd: true });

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
      // not there until it is started below, which is after what a signal reaches it through
      let child: ChildProcess | undefined;

      // once the group is known to be empty its number is nobody's: a pipe held by a child
      // that left the group keeps `close` waiting, and a number that is free can be taken
      let emptied = false;

      /** Signals the group, or the manager alone where there is none or it is already gone. */
      const end = (signal: NodeJS.Signals): void => {
        if (grouped && child?.pid !== undefined && !emptied) {
          try {
            process.kill(-child.pid, signal);

            return;
          } catch (error) {
            // no such group: nothing in it is left, and it is not asked again
            emptied = (error as NodeJS.ErrnoException).code === 'ESRCH';
          }
        }

        child?.kill(signal);
      };

      // the signals are the process's, and are handled for every install running at once
      // (see `live.ts`); what this one owns is its `exit`, and the registration
      const exiting = (): void => {
        progress?.end();
        end('SIGKILL');
      };
      let untrack: (() => void) | undefined;
      const release = (): void => {
        untrack?.();
        process.off('exit', exiting);
      };

      /** `left` is why the stop is in doubt, and is shown with what the manager printed. */
      const timedOut = (left?: string): CLIError =>
        failure(
          `${manager.name} took longer than ${Math.max(1, Math.round(timeout / 1000))} seconds to ${doing} and was stopped${left === undefined ? '' : ', but something it started did not end'}.`,
          left === undefined ? printed : `${printed}\n${left}`
        );
      let stopped = false;
      // Windows: what `taskkill` came to, which is `undefined` once the tree is known to have
      // ended and otherwise why it is not, and which `close` waits for before it says so
      let tree: Promise<string | undefined> | undefined;
      // and what it said, once it has: a survivor that still holds the pipes is never reported by
      // `close`, only by `giveUp`, and it is the case this answer is for
      let treeSaid: string | undefined;
      // after this the group's number is no longer ours to signal: nothing waits on it, and
      // a number that is free can be somebody else's
      let gaveUp = false;
      let escalate: NodeJS.Timeout | undefined;
      let giveUp: NodeJS.Timeout | undefined;
      const expire = (): void => {
        stopped = true;
        // on Windows the tree is ended with `taskkill`, since there is no group (see
        // `endTree()`); and only then is the child itself killed, because taskkill finds the
        // tree through it
        if (process.platform === 'win32' && child?.pid !== undefined) {
          tree = endTree(spawn, child.pid);
          void tree.then((left) => {
            treeSaid = left;
            child?.kill();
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
          child?.stdout?.destroy();
          child?.stderr?.destroy();
          release();
          const open = 'its output was still open ten seconds after it was stopped';

          reject(timedOut(treeSaid === undefined ? open : `${open}\n${treeSaid}`));
        }, 10_000);
        giveUp.unref();
      };
      // the manager is given `timeout` of **running** time (SIG-1078): while the installer is
      // stopped with Ctrl-Z neither it nor its manager is running, and a stop longer than the
      // timeout is not an install that took too long. Monotonic, since a clock that is set
      // back while stopped must not give or take time
      let timer: NodeJS.Timeout | undefined;
      let left = timeout;
      let since = 0;
      let held = false;
      const hold = (): void => {
        // a timer that has gone off is the stop, and what it is waiting on is not paused
        if (!held && !stopped) {
          held = true;
          left = Math.max(0, left - (performance.now() - since));
          clearTimeout(timer);
          timer = undefined;
        }

        progress?.pause();
      };
      const unhold = (): void => {
        if (held) {
          held = false;
          since = performance.now();
          timer = setTimeout(expire, left);
        }

        progress?.resume();
      };

      // a manager with no group of its own still has a spinner to put away, and Windows ends a
      // process on `^C` without asking anything else to restore the cursor
      if (grouped || progress !== undefined) {
        untrack = track({ end, finish: () => progress?.end(), grouped, hold, unhold });
        process.once('exit', exiting);
      }

      // started only now, with the listeners on: a signal is handed to them on a later turn
      // of the loop, by when there is a child to pass it to. Attached after `spawn()`, a
      // `SIGTERM` between the two ended this process and left the manager running (SIG-1444)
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
        release();
        reject(
          new CLIError(
            `Could not run ${manager.name} to ${doing}: ${escapeControls((error as Error).message)}`
          )
        );

        return;
      }

      since = performance.now();
      timer = setTimeout(expire, timeout);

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
        release();

        if (stopped) {
          // whatever in the group ignored the first signal, which is no longer anything
          // to wait for: the manager has gone, and so has the pipe
          if (grouped && !gaveUp) {
            end('SIGKILL');
          }

          // the manager can close before `taskkill` has finished saying what it did, and
          // what is said of the stop is its answer; `giveUp` stays for a `taskkill` that
          // never answers
          void Promise.resolve(tree).then((left) => {
            clearTimeout(giveUp);
            reject(timedOut(left));
          });
        } else {
          clearTimeout(giveUp);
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

/** What `taskkill` printed is kept to this much, which is more than a tree of a few dozen says. */
const TASKKILL_MAX = 16 * 1024;

/** How long the processes `taskkill` named are given to be gone, after it has gone. */
const TREE_GONE_WITHIN = 2000;

/**
 * Ends a manager's tree on Windows, where there is no process group, with `taskkill /T /F`.
 *
 * Through a shell the child is `cmd.exe` and the manager is its child, which a kill of the
 * first leaves running, and a manager that is a program of its own has children too. It is
 * run by its full path, since a bare name is looked for in the working directory and
 * `PATH`, and the caller kills the child itself only afterwards, because taskkill finds
 * the tree through it.
 *
 * **A non-zero exit is not by itself a tree that survived (SIG-1100, SIG-1123).** Microsoft
 * documents no exit code for `taskkill`. What is observed, in Buildbot's issue 6140 and again
 * in Codex's plugin issue 423, is `128` for a process that was not running when it came to
 * it, and with `/T` that is a child that ended while the tree was being walked: it
 * printed `ERROR: The process with PID n (child process of PID m) could not be
 * terminated. Reason: There is no running instance of the task.` for it, `SUCCESS` for
 * the rest, and exited `128` over a tree that was gone. The same walk was then seen to exit
 * `255`, so the code is **not** what is asked: it says which way `taskkill` failed, and the
 * processes say whether the tree is still there. What is asked is whether `taskkill` walked a
 * tree (it named a process other than the manager, and was not itself killed before it
 * finished) and whether every number it named (they are not translated, and its sentences
 * are) is no longer running. If so the tree ended, whatever the exit. Anything else keeps the
 * message, with the exit code and what it printed, so that the next one can be told
 * apart. A process the walk never named is not looked for, which is the trust a zero exit
 * already had, and an answer longer than `TASKKILL_MAX` is never excused: the part that was
 * cut is a part whose pids were never read, so a refusal there would be a survivor reported
 * as ended.
 *
 * @param spawn - `child_process.spawn`, which `run()` has already loaded.
 * @param pid - The manager's, or the shell's, process.
 * @returns `undefined` when the tree ended, and otherwise what to say about it.
 */
function endTree(spawn: typeof spawnProcess, pid: number): Promise<string | undefined> {
  return new Promise((done) => {
    let said = '';
    // what was cut off is what was never read, and a refusal there would be a survivor nobody
    // asked about, so a cut answer is never excused
    let cut = false;
    let settled = false;
    const settle = (left: string | undefined): void => {
      if (!settled) {
        settled = true;
        done(left);
      }
    };

    try {
      const killer = spawn(system32('taskkill.exe'), ['/pid', String(pid), '/T', '/F'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const keep = (chunk: Buffer): void => {
        const next = said + chunk.toString();

        cut ||= next.length > TASKKILL_MAX;
        said = next.slice(0, TASKKILL_MAX);
      };

      killer.stdout?.on('data', keep);
      killer.stderr?.on('data', keep);
      killer.once('error', (error) => settle(`taskkill could not be run: ${error.message}`));
      killer.once('close', (code, signal) => {
        if (code === 0) {
          settle(undefined);

          return;
        }

        // the manager's own line names its parent, which is this process and is no part of
        // the tree: it is running, and asking about it would keep the message for ever
        const named = [...new Set((said.match(/\b[1-9]\d{0,9}\b/gu) ?? []).map(Number))].filter(
          (number) => number !== process.pid
        );
        // it walked a tree, there is something to say about every process it named, all of what
        // it said was read, and it was not killed before it had said it (no exit code of its own)
        const walked = !cut && code !== null && named.some((number) => number !== pid);

        void (walked ? stillRunning(named) : Promise.resolve<number[]>([])).then((left) => {
          const out = said.trim();

          settle(
            walked && left.length === 0
              ? undefined
              : `taskkill /T /F exited ${code ?? signal}${left.length > 0 ? `, and ${left.join(', ')} still running` : ''}${out === '' ? '' : `: ${out}`}${cut ? ` (cut at ${TASKKILL_MAX / 1024} KiB)` : ''}`
          );
        });
      });
    } catch (error) {
      settle(`taskkill could not be run: ${(error as Error).message}`);
    }
  });
}

/** Which of these processes are still running, once they have had `TREE_GONE_WITHIN` to end. */
async function stillRunning(pids: readonly number[]): Promise<number[]> {
  const until = performance.now() + TREE_GONE_WITHIN;
  let left = pids.filter((pid) => !processIsGone(pid));

  while (left.length > 0 && performance.now() < until) {
    await new Promise((done) => setTimeout(done, 50));
    left = left.filter((pid) => !processIsGone(pid));
  }

  return left;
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
