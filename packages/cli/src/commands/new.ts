/**
 * `sigil new`: scaffold an app.
 *
 * ## What it asks, and what it works out
 *
 * It asks about the three things that change what gets written and have no
 * defensible default for a project that does not exist yet: the name, the
 * language, and whether there is one command or several. It asks about a linter
 * because people have preferences there and the answer is a config file nobody
 * enjoys writing twice.
 *
 * A full-screen app is a fourth, and it is asked **after** the layout because it
 * is something a command does rather than a way of arranging them. Only when
 * there is one does it go on to ask where it is launched from -- the app itself,
 * or a command of its own -- and which template syntax it is written in.
 *
 * Whether the app can be mounted into another sigil app is not asked about
 * either, and has no flag: every app is scaffolded mountable, and deleting the
 * `sigil.extension` key from its `package.json` is the opt-out (SIG-994).
 *
 * The package manager is asked about only when more than one is installed:
 * `--pm` answers it, one found on `PATH` is used without asking, none found is
 * npm, and `--yes` takes the one that ran `create`, then pnpm, then npm
 * (`askManager()`). Git is not asked about; it just does it, unless the project is inside
 * a repository already.
 *
 * ## Inside a monorepo
 *
 * Run in a workspace, the app is a package of it (SIG-1430): the manager is the
 * workspace's, nothing is written that only a repository's root is read for, and the
 * directory is added to the member globs when they do not cover it. What the workspace
 * has decided is not asked about. `--no-workspace` makes a standalone project anyway.
 * Everything that can be refused is refused before anything is written.
 */

import { displayPath } from '../build/index.ts';
import { detectedManager, inRepository } from '../build/package-manager.ts';
import {
  type AnyManager,
  binProblem,
  commandNameProblem,
  type Language,
  LANGUAGES,
  type Layout,
  LAYOUTS,
  type Linter,
  isExactVersion,
  type Manager,
  MANAGERS,
  nameProblem,
  otherSyntaxCommand,
  runScript,
  scaffold,
  type ScaffoldFile,
  type Syntax,
  SYNTAXES,
  type Tui,
  unscoped,
} from '../scaffold/index.ts';
import { invokingManager, newCommand } from '../scaffold/invocation.ts';
import {
  addMember,
  canAddMember,
  findWorkspaceRoot,
  fromRoot,
  membership,
  type Members,
  type Membership,
  membersOf,
  packageAbove,
  realTarget,
  rootHasBiome,
  rootLinterConfig,
  simplePlaces,
  usesPnp,
  declaresWorkspaces,
} from '../scaffold/workspace.ts';
import { windowsWord, word } from '../shell.ts';
import { command, type AnyCommand, CLIError, UsageError } from '@ttylabs/sigil';
import { confirm, select, textPrompt } from '@ttylabs/sigil/components/prompt';
import { writeOut, writeTo } from '@ttylabs/sigil/output';
import { expand } from '@ttylabs/sigil/paths';
import { comspec, which } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** This toolchain's own manifest, for the versions it writes. */
function toolchainManifest(): { devDependencies: Record<string, string>; version: string } {
  const path = new URL('../../package.json', import.meta.url);
  return JSON.parse(readFileSync(path, 'utf-8')) as {
    devDependencies: Record<string, string>;
    version: string;
  };
}

/**
 * What each question's answer is when `--yes` takes it, written once.
 *
 * The menus and the confirmation preselect the same entries: each is handed its
 * default as `value` (or `default`) rather than the highlight being the first row of
 * a list, so the highlighted entry and the value `--yes` takes cannot drift apart,
 * and moving a default moves both. `tui` is whether there is a full-screen app, which
 * nobody is given unless they ask. The package manager is the one default that is not
 * a constant -- it is whichever of the installed ones `askManager()` prefers -- and is
 * defined there. Exported for the test that proves the menus read it.
 */
export const DEFAULTS: {
  readonly language: Language;
  readonly layout: Layout;
  readonly linter: Linter;
  readonly syntax: Syntax;
  readonly tui: boolean;
} = {
  language: 'ts',
  layout: 'multi',
  linter: 'oxlint',
  syntax: 'jsx',
  tui: false,
};

/** The shell a program is started through: Windows's, by its path, where a `.cmd` needs one. */
function spawnShell(): string | false {
  // `shell: true` falls back to a bare `cmd.exe`, looked for in the working directory
  return process.platform === 'win32' ? comspec() : false;
}

/**
 * The environment a program `sigil new` starts gets: this one, with Windows told not to
 * look for a command in the working directory, which is where its shell looks first. The
 * variable is read by nothing elsewhere. It reaches what those programs start, so an
 * install script there is found on the same terms (SIG-1425).
 */
function spawnEnv(): NodeJS.ProcessEnv {
  return { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' };
}

/**
 * The exact version of the manager this machine has, if it answers with one.
 *
 * Asked of the manager that will write the lockfile, because the release workflow
 * installs the one that has to read it back: a developer on pnpm 9 who got CI
 * on whatever this repository uses could fail a frozen install on a tag, which
 * is the one run nobody gets to redo. And what a release installs beside a
 * token that can write to the repository is one version somebody chose, not
 * whatever is newest that day (SIG-1412). Run from the temp directory rather than
 * from where the app goes, since pnpm reads the `packageManager` of the
 * project it is in and may report a different pnpm than the developer's own.
 *
 * `undefined` for anything that is not a plain version -- a failed spawn, a
 * non-zero exit, a line of banner -- and the scaffold then installs by major.
 *
 * @param manager - The manager to ask.
 * @returns The version, e.g. `12.21.0`.
 */
function installedVersion(manager: 'pnpm' | 'vlt'): string | undefined {
  const result = spawnSync(manager, ['--version'], {
    cwd: tmpdir(),
    env: spawnEnv(),
    encoding: 'utf-8',
    shell: spawnShell(),
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 15_000,
  });
  const text = result.status === 0 ? result.stdout.trim() : '';
  return isExactVersion(text) ? text : undefined;
}

/**
 * Which package manager to use, asked only when there is something to ask.
 *
 * What is knowable is which ones are installed, which is what `which` is for.
 * One installed is not a question. Several is a real preference, so it is asked,
 * with the one that ran `create` preselected, else pnpm, which somebody went and
 * installed on purpose. `npm_config_user_agent` is not read here: run as `sigil`,
 * it would name whatever happened to start the process, and a global install sets
 * nothing.
 *
 * @param argv - The parsed options.
 * @param yes - Whether to take the default rather than asking.
 * @returns The manager to use.
 */
async function askManager(argv: Record<string, unknown>, yes: boolean): Promise<Manager> {
  if (typeof argv.pm === 'string') {
    return argv.pm as Manager;
  }

  const installed = await installedOf(MANAGERS);

  // npm ships with node, so nothing found means a PATH this cannot see rather
  // than a machine with no package manager on it -- and naming the one that is
  // always there beats refusing to finish a scaffold that is already written
  if (installed.length === 0) {
    return 'npm';
  }
  if (installed.length === 1) {
    return installed[0] as Manager;
  }

  const preferred: Manager =
    installed.find((name) => name === invokingManager()) ??
    (installed.includes('pnpm') ? 'pnpm' : 'npm');

  if (yes) {
    return preferred;
  }

  return (await select({
    choices: installed.map((name) => ({ label: name, value: name })),
    initial: installed.indexOf(preferred),
    message: 'Which package manager would you like to use?',
  })) as Manager;
}

/** The managers among `names` that are on `PATH`. */
async function installedOf<T extends string>(names: readonly T[]): Promise<T[]> {
  const found = await Promise.all(
    names.map(async (name) => ((await which(name, { excludeCwd: true })) ? name : null))
  );
  return found.filter((name) => name !== null) as T[];
}

/** Whether a directory is absent or empty, which is the only place to scaffold. */
function usable(dir: string): boolean {
  if (!existsSync(dir)) {
    return true;
  }
  try {
    // a lone `.git` is fine: `git init` then `sigil new` is an ordinary order
    // to do things in, and refusing it would be refusing the case
    return readdirSync(dir).filter((name) => name !== '.git').length === 0;
  } catch {
    return false;
  }
}

const newApp: AnyCommand = command({
  args: [
    {
      desc: 'The package name, which may be scoped; the directory and executable are named after it',
      name: '[project-name]',
    },
  ],
  desc: 'Create a new app',
  examples: [
    { label: 'Start an app; it asks about what no flag answers', text: 'sigil new my-cli' },
    { label: 'Take every default, for a script or an agent', text: 'sigil new my-cli --yes' },
    {
      label: 'Add a CLI to a monorepo, as a package of the workspace',
      text: 'sigil new @acme/cli --dir apps/cli --bin acme --yes',
    },
    {
      label: 'Include a full-screen app, launched from a command',
      text: 'sigil new my-cli --tui-command dashboard --yes',
    },
    {
      label: 'Write one command, with no subcommands, in JavaScript',
      text: 'sigil new my-cli --layout single --lang js --yes',
    },
    {
      label: 'Make a standalone project inside a monorepo',
      text: 'sigil new my-cli --no-workspace --yes',
    },
  ],
  // the usage line and the examples name what the reader typed, which `create` changes
  help: ({ generated }) => generated.replaceAll('sigil new', newCommand),
  options: {
    '--bin [name]': {
      desc: 'What the executable is called, defaulting to the name without its scope',
    },
    '--cwd [dir]': {
      desc: 'The directory to create it in, defaulting to the working directory',
    },
    '--dir [path]': {
      desc: 'Exactly the directory to create it in',
    },
    '--lang [lang]': {
      choices: [...LANGUAGES],
      desc: 'Which language the app is written in',
    },
    '--linter [linter]': {
      choices: ['oxlint', 'eslint', 'biome', 'none'],
      desc: 'Which linter to set up',
    },
    '--no-git': { desc: 'Do not run git init' },
    '--pm [manager]': {
      // `bun` and `yarn` only name the manager a workspace already uses
      choices: [...MANAGERS, 'bun', 'yarn'],
      desc: 'Which package manager to set the app up with',
    },
    '--no-install': { desc: 'Do not install dependencies' },
    '--layout [layout]': {
      choices: [...LAYOUTS],
      desc: 'One command (single) or a commands directory (multi)',
    },
    '--no-workspace': { desc: 'Make a standalone project, even inside a monorepo' },
    '--syntax [syntax]': {
      choices: [...SYNTAXES],
      desc: 'Which template syntax the full-screen app is written in: jsx, or ui for the Sigil UI template',
    },
    // its own destination rather than the negated twin of `--tui`, which is what
    // `negate: false` is for: `--tui` has to stay `false` when it was not passed,
    // and `--no-tui` is the only way to say a script does not want the question
    '--no-tui': {
      desc: 'Do not include a full-screen app, and do not ask',
      negate: false,
      type: 'bool',
    },
    '--tui': {
      desc: 'Include a full-screen app, launched from the app itself',
      type: 'bool',
    },
    '--tui-command [name]': {
      desc: 'Include a full-screen app, launched from a command of this name',
    },
    '-y, --yes': {
      desc: 'Take the defaults for anything not passed. The name has none, so it is still required',
      type: 'bool',
    },
  },

  async run({ argv }) {
    const yes = Boolean(argv.yes);

    // first, before the name is asked for: a flag that cannot work is refused
    // before any question, so nothing has been answered when it is
    checkTuiFlags(argv, yes);
    const givenBin = argv.bin as string | undefined;
    const badBin = givenBin === undefined ? undefined : binProblem(givenBin);
    if (badBin) {
      throw new CLIError(`${badBin}: "${givenBin}"`);
    }
    if (argv.cwd !== undefined && argv.dir !== undefined) {
      throw new CLIError(
        '--cwd says which directory to create the project in, and --dir which directory it is. Pass one of them.'
      );
    }

    const dirFlag =
      argv.dir === undefined ? undefined : resolve(process.cwd(), expand(argv.dir as string));
    const parent =
      dirFlag === undefined ? parentDir(argv.cwd as string | undefined) : dirname(dirFlag);
    const blocked = parentProblem(parent);
    if (blocked) {
      throw new CLIError(blocked);
    }

    const root = findWorkspaceRoot(realTarget(parent));
    const member = argv.workspace === false ? undefined : root;
    // at the root of a workspace, or anywhere in it, the name does not say where
    const placed = dirFlag !== undefined || argv.cwd !== undefined || member === undefined;

    const name = await askName(
      argv.projectName as string | undefined,
      yes,
      placed ? parent : undefined,
      dirFlag,
      givenBin
    );
    // asked again of a name that came from the argument, which the prompt never
    // saw; for one that was typed it is the check the prompt already passed
    const problem = nameProblem(name, givenBin);
    if (problem) {
      throw new CLIError(`${problem}: "${name}"`);
    }

    const workspace = member === undefined ? undefined : await workspaceManager(member, argv, yes);
    if (workspace === undefined && (argv.pm === 'bun' || argv.pm === 'yarn')) {
      throw new CLIError(
        `--pm ${argv.pm} is for a workspace that already uses it. A new project is set up with ${MANAGERS.join(', ')}.`
      );
    }

    let dir = dirFlag ?? join(parent, unscoped(name));
    if (!placed) {
      dir = await askPlace(workspace as WorkspaceOf, unscoped(name), yes);
    }
    const taken = dirProblem(dir) ?? parentProblem(dirname(dir));
    if (taken) {
      throw new CLIError(taken);
    }
    // here and not with the edit below, so that nothing is answered for a directory that
    // cannot be used
    const left = workspace && exclusionProblem(workspace, dir);
    if (left) {
      throw new CLIError(`${left}. Choose another directory with --dir, or pass --no-workspace.`);
    }

    const bin = await askBin(argv, yes, name, workspace?.root);
    const language = await askLanguage(argv, yes);
    const layout = await askLayout(argv, yes);
    const tui = await askTui(argv, yes, layout, bin);
    const syntax = await askSyntax(argv, yes, tui);
    const inherited = workspace && rootLinterConfig(workspace.root);
    // the root's setup covers the package, unless a linter was asked for by name
    const linter =
      inherited !== undefined && argv.linter === undefined ? 'none' : await askLinter(argv, yes);
    const pm: AnyManager = workspace?.manager ?? (await askManager(argv, yes));
    const plan = workspace && (await planMembership(workspace, dir, yes));

    const own = toolchainManifest();
    const files = scaffold({
      language,
      layout,
      linter,
      // the release workflow installs and runs the app's tests, and doing that
      // with a manager the app was not set up with is how a scaffolded CI fails
      // on its first tag
      manager: pm,
      name,
      bin,
      member: workspace !== undefined,
      nestedBiome: workspace !== undefined && rootHasBiome(workspace.root),
      // only a standalone pnpm or vlt app reads it, so the others do not pay for a process
      managerVersion:
        (pm === 'pnpm' || pm === 'vlt') && !workspace ? installedVersion(pm) : undefined,
      syntax,
      tui,
      version: own.version,
      versions: own.devDependencies,
    });

    // a standalone project inside a workspace: pnpm and vlt would install the workspace
    // instead of it unless told otherwise
    const inside = workspace === undefined ? root : undefined;
    if (inside !== undefined && pm === 'vlt') {
      files.push({ contents: '{}\n', path: 'vlt.json' });
    }
    const installArgs =
      inside !== undefined && pm === 'pnpm' ? ['install', '--ignore-workspace'] : ['install'];

    write(dir, files);

    // edited after the files are written, so a scaffold that fails leaves it alone
    let joined = plan?.state !== 'absent';
    if (plan?.add) {
      try {
        joined = await addMember(workspace!.root, workspace!.manager, plan.path);
      } catch (error) {
        writeTo(process.stderr, `\n${(error as Error).message}\n`);
      }
    }

    if (argv.git !== false && !workspace && !inRepository({ root: realTarget(dir) })) {
      run('git', ['init', '--quiet'], dir);
    }
    // sigil does not run Yarn, and a package that is not a member would not be installed
    const install = argv.install !== false && pm !== 'yarn' && joined;
    if (install) {
      writeOut(`\nInstalling with ${pm}...\n`);
      run(pm, installArgs, workspace?.root ?? dir, workspace !== undefined);
    }

    const cd = displayPath(relative(process.cwd(), dir) || '.');
    writeOut(
      `\nCreated ${name} in ${displayPath(dir)}.\n` +
        (plan ? membershipNote(plan, joined) : '') +
        (inherited !== undefined && linter === 'none'
          ? `The workspace root has ${inherited}, so the package has no linter setup of its own.\n`
          : '') +
        (inside === undefined ? '' : insideNote(inside, dir, pm)) +
        `\n  cd ${quoted(cd.startsWith('-') ? `./${cd}` : cd)}\n` +
        (install ? '' : `  ${pm} ${installArgs.join(' ')}\n`) +
        (tui?.at === 'root' ? `  ${runScript(pm, 'dev')}\n` : '') +
        (tui?.at === 'command' ? `  ${runScript(pm, 'dev', tui.command)}\n` : '') +
        `  ${runScript(pm, 'dev', '--help')}\n` +
        // said once, after the steps and only to somebody who was given JSX: a
        // build is the price of it, and the other syntax is the answer to
        // paying it. One line, and the command is one that runs as it is written;
        // it is not wrapped, since the terminal does that and a hard break at
        // 88 columns is wrong at every other width
        (tui && syntax === 'jsx'
          ? `\nThe app is in JSX, so \`dev\` builds it before it runs. The Sigil UI template is the build-free alternative: \`${otherSyntaxCommand({ language, layout, linter, manager: pm, name, syntax, tui })}\`\n`
          : '')
    );
  },
});

/** A workspace, and the manager it uses. */
interface WorkspaceOf {
  readonly root: string;
  readonly manager: AnyManager;
}

/** A path to paste into a shell. */
function quoted(path: string): string {
  const posix = word(path);
  return posix === path || process.platform !== 'win32' ? posix : windowsWord(path);
}

/**
 * The manager of a workspace, which is not a choice where the workspace says.
 *
 * `devEngines`, `packageManager`, a lockfile, `vlt.json` or `pnpm-workspace.yaml` say. A
 * `workspaces` list with none of them could be npm's, Bun's or vlt's, so `--pm` or a
 * question says, and `--yes` does not guess between several that are installed.
 *
 * @param root - The workspace's root.
 * @param argv - The parsed options.
 * @param yes - Whether to take the default rather than asking.
 * @returns The workspace.
 */
async function workspaceManager(
  root: string,
  argv: Record<string, unknown>,
  yes: boolean
): Promise<WorkspaceOf> {
  const given = argv.pm as AnyManager | undefined;
  const declared = detectedManager({ root });
  if (declared !== undefined && given !== undefined && given !== declared) {
    throw new CLIError(
      `The workspace at ${displayPath(root)} uses ${declared}, and --pm says ${given}. Leave --pm out, or pass --no-workspace for a standalone project.`
    );
  }

  let manager = declared ?? given;
  if (manager === undefined) {
    const installed = await installedOf(['npm', 'vlt', 'bun'] as const);
    if (installed.length <= 1) {
      manager = installed[0] ?? 'npm';
    } else if (yes || !process.stdin.isTTY) {
      throw new UsageError(
        `Nothing in ${displayPath(root)} says which package manager the workspace uses. Pass --pm <${installed.join('|')}>.`,
        'missing-option'
      );
    } else {
      manager = (await select({
        choices: installed.map((name) => ({ label: name, value: name })),
        message: 'Which package manager does this workspace use?',
      })) as AnyManager;
    }
  }

  if (manager === 'yarn' && usesPnp(root)) {
    throw new CLIError(
      `The workspace at ${displayPath(root)} uses Yarn Plug'n'Play, which sigil does not support. Set \`nodeLinker: node-modules\` in .yarnrc.yml, or pass --no-workspace.`
    );
  }
  // npm, Bun and Yarn read `workspaces` in package.json and no other file, so a root that
  // only another manager's file makes one is not to be given a second list
  if (manager !== 'pnpm' && manager !== 'vlt' && !declaresWorkspaces(root)) {
    throw new CLIError(
      `The workspace at ${displayPath(root)} is declared in a file ${manager} does not read: package.json has no \`workspaces\`. Remove the lockfile or \`packageManager\` that says ${manager} if it is stale, or pass --no-workspace for a standalone project.`
    );
  }
  return { root, manager };
}

/**
 * Where in a workspace the package goes, when no flag said.
 *
 * A directory a member glob covers is the answer by itself. At the root, or inside another
 * package, the places the globs name are offered. Anywhere else, so is the directory itself.
 *
 * @param workspace - The workspace.
 * @param name - The directory's name.
 * @param yes - Whether to take the only answer rather than asking.
 * @returns The directory to create.
 */
async function askPlace(workspace: WorkspaceOf, name: string, yes: boolean): Promise<string> {
  const { root, manager } = workspace;
  const { patterns } = membersOf(root, manager);
  const cwd = realTarget(process.cwd());
  const holder = packageAbove(root, cwd);
  const here = holder === undefined && cwd !== root ? join(cwd, name) : undefined;

  if (
    here !== undefined &&
    membership(patterns, fromRoot(root, here), manager).state === 'member'
  ) {
    return here;
  }
  if (holder !== undefined) {
    writeOut(
      `${displayPath(fromRoot(root, holder))} is a package, so the new one does not go inside it.\n`
    );
  }

  const places = simplePlaces(patterns)
    .map((place) => join(root, place, name))
    .filter((dir) => !exclusionProblem(workspace, dir))
    .filter((dir) => packageAbove(root, dirname(dir)) === undefined);

  if (yes || !process.stdin.isTTY) {
    // the one place the workspace plainly has for it, and never one of several
    if (yes && here === undefined && places.length === 1) {
      return places[0] as string;
    }
    const found = places.map((dir) => fromRoot(root, dir)).join(', ');
    throw new UsageError(
      `Where in the workspace at ${displayPath(root)} should it go? Pass --dir <path>${found ? ` (its globs have room at ${found})` : ''}, or --no-workspace for a standalone project.`,
      'missing-option'
    );
  }

  const offered = [...new Set([...(here ? [here] : []), ...places, join(root, 'cli')])].filter(
    (dir) => !dirProblem(dir) && !parentProblem(dirname(dir)) && !exclusionProblem(workspace, dir)
  );
  const picked = (await select({
    choices: [
      ...offered.map((dir) => ({
        hint: dir === here ? 'here' : undefined,
        label: `${fromRoot(root, dir)}/`,
        value: dir,
      })),
      { hint: 'type one', label: 'another path', value: '' },
    ],
    message: 'Where should it go?',
  })) as string;
  if (picked) {
    return picked;
  }

  const typed = await textPrompt({
    message: 'Which directory, from the workspace root?',
    validate: (value) => placeProblem(workspace, value.trim()),
  });
  return resolve(root, typed.trim());
}

/** What is wrong with a directory typed at the prompt. */
function placeProblem(workspace: WorkspaceOf, typed: string): string | undefined {
  const { root } = workspace;
  const dir = resolve(root, typed);
  const path = fromRoot(root, dir);
  if (typed === '' || path === '' || path === '..' || path.startsWith('../') || isAbsolute(path)) {
    return 'A directory inside the workspace is required';
  }
  const holder = packageAbove(root, dirname(dir));
  return holder === undefined
    ? (dirProblem(dir) ?? parentProblem(dirname(dir)) ?? exclusionProblem(workspace, dir))
    : `${fromRoot(root, holder)} is a package, so the new one cannot go inside it`;
}

/**
 * What the executable is called.
 *
 * The package's name without its scope, which is asked about only when that is `cli`: the
 * usual name of the directory and rarely of the command.
 */
async function askBin(
  argv: Record<string, unknown>,
  yes: boolean,
  name: string,
  root: string | undefined
): Promise<string> {
  if (typeof argv.bin === 'string') {
    return argv.bin;
  }
  const bin = unscoped(name);
  if (bin !== 'cli' || yes || !process.stdin.isTTY) {
    return bin;
  }

  const project = name.startsWith('@') ? name.slice(1, name.indexOf('/')) : rootName(root);
  const suggested = project !== undefined && !binProblem(project) ? project : bin;
  return (
    await textPrompt({
      default: suggested,
      message: 'What should the executable be called?',
      validate: (value) => binProblem(value.trim() || suggested),
      value: suggested,
    })
  ).trim();
}

/** A workspace's own name, without a scope, if its manifest has one. */
function rootName(root: string | undefined): string | undefined {
  if (root === undefined) {
    return undefined;
  }
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as {
      name?: unknown;
    };
    return typeof manifest.name === 'string' ? unscoped(manifest.name) : undefined;
  } catch {
    return undefined;
  }
}

/** How the new package comes to be a member, settled before anything is written. */
interface Plan {
  readonly state: Membership;
  /** The directory, from the root. */
  readonly path: string;
  readonly members: Members;
  /** The glob that covers it, for a member. */
  readonly glob?: string;
  /** Whether the workspace file is to be edited. */
  readonly add: boolean;
}

/** Whether the workspace covers a directory, and the file that says so. */
function membershipOf({ root, manager }: WorkspaceOf, dir: string) {
  const path = fromRoot(root, realTarget(dir));
  const members = membersOf(root, manager);
  const nested = packageAbove(root, dirname(join(root, path))) !== undefined;
  return { path, members, ...membership(members.patterns, path, manager, nested) };
}

/** What is wrong with a directory that a `!` glob takes out of the workspace. */
function exclusionProblem(workspace: WorkspaceOf, dir: string): string | undefined {
  const { glob, members, path, state } = membershipOf(workspace, dir);
  return state === 'excluded'
    ? `${path} is left out of the workspace by "${glob}" in ${members.file}`
    : undefined;
}

/**
 * Settles the workspace file: nothing to do, an edit that was agreed to, or a line to print.
 *
 * @param workspace - The workspace.
 * @param dir - The new package's directory, which no glob excludes.
 * @param yes - Whether the edit is agreed to already.
 * @returns The plan.
 */
async function planMembership(workspace: WorkspaceOf, dir: string, yes: boolean): Promise<Plan> {
  const plan = membershipOf(workspace, dir);
  const { members, path } = plan;
  if (plan.state !== 'absent' || !canAddMember(workspace.root, members, path)) {
    return { ...plan, add: false };
  }
  if (yes) {
    return { ...plan, add: true };
  }
  if (!process.stdin.isTTY) {
    throw new UsageError(
      `${path} has to be added to ${members.file}. Pass --yes to allow the edit.`,
      'missing-option'
    );
  }
  return {
    ...plan,
    add: await confirm({ default: true, message: `Add "${path}" to ${members.file}?` }),
  };
}

/** What the summary says about the workspace file. */
function membershipNote(plan: Plan, joined: boolean): string {
  const { add, glob, members, path, state } = plan;
  const key = members.file === 'pnpm-workspace.yaml' ? 'packages' : 'workspaces';
  if (state === 'member') {
    return `It is a member of the workspace already: "${glob}" in ${members.file} covers it.\n`;
  }
  if (add && joined) {
    return `Added "${path}" to \`${key}\` in ${members.file}.\n`;
  }
  const line =
    members.file === 'pnpm-workspace.yaml'
      ? `  - '${path.replaceAll("'", "''")}'`
      : `  ${JSON.stringify(path)}`;
  return state === 'unknown'
    ? `Could not tell whether ${members.file} covers ${path}. If it does not, add it to \`${key}\`:\n\n${line}\n`
    : `It is not in the workspace yet. Add it to \`${key}\` in ${members.file} before installing:\n\n${line}\n`;
}

/** What the summary says about a standalone project made inside a workspace. */
function insideNote(root: string, dir: string, pm: AnyManager): string {
  const manager = detectedManager({ root }) ?? pm;
  const members = membersOf(root, manager);
  const path = fromRoot(root, realTarget(dir));
  return membership(members.patterns, path, manager).state === 'member'
    ? `The workspace's ${members.file} covers this directory, so ${manager} treats it as a member all the same.\n`
    : '';
}

/**
 * The directory the project is created *in*.
 *
 * The name is validated as an npm package name, so it can never hold a
 * separator -- which is what made `sigil new ~/projects/my-cli` an error rather
 * than a location, and what left an `isAbsolute(name)` branch here that could
 * not be reached. Saying where and saying what it is called are two questions,
 * so they are two inputs.
 *
 * `expand()` rather than `resolve()` alone, because a `~` only reaches a
 * process when the shell did not eat it -- `--cwd "~/projects"` is quoted, and
 * `resolve()` would make a directory *called* `~`. That is the failure
 * `paths.ts` already records, met from the one place a user hands this tool a
 * path to write into.
 *
 * It is not required to exist: the scaffold makes each file's directory as it
 * goes, so a `--cwd` naming somewhere new is `mkdir -p` rather than an error.
 *
 * @param cwd - What `--cwd` said, if anything.
 * @returns The absolute directory to create the project inside.
 */
function parentDir(cwd: string | undefined): string {
  return cwd === undefined ? process.cwd() : resolve(process.cwd(), expand(cwd));
}

/**
 * What is wrong with the directory a project would be made in, if anything.
 *
 * One message in one place: it is asked of a name that came as an argument, after
 * the answer, and of a name typed at the prompt, as it is typed.
 *
 * @param dir - The project's own directory.
 * @returns What is wrong with it, or `undefined`.
 */
function dirProblem(dir: string): string | undefined {
  return usable(dir) ? undefined : `${displayPath(dir)} already exists and is not empty`;
}

/**
 * Why nothing can be created inside `parent`, if that is so.
 *
 * `--cwd` need not exist, since the scaffold makes each directory as it goes, but
 * the nearest part of it that does has to be a directory: a file there, or anywhere
 * above, is `ENOTDIR` from the first `mkdir` -- after every question was answered,
 * with the system's words. Asked before the first one instead.
 *
 * @param parent - The directory the project would be created in.
 * @returns What is wrong with it, or `undefined`.
 */
function parentProblem(parent: string): string | undefined {
  let nearest = parent;
  while (!existsSync(nearest)) {
    const up = dirname(nearest);
    if (up === nearest) {
      return undefined;
    }
    nearest = up;
  }
  return statSync(nearest).isDirectory()
    ? undefined
    : `${displayPath(nearest)} is a file, so a project cannot be created ${nearest === parent ? 'there' : `in ${displayPath(parent)}`}`;
}

/**
 * What is wrong with a name typed at the prompt, which is everything that would
 * refuse it once it was answered.
 *
 * The same two checks `run` makes of a name that came as an argument -- the
 * package-name rule and the directory being usable -- so that a name which would be
 * refused can be corrected where it is typed, in the same field, instead of the run
 * ending and starting again. They are the same functions rather than a second copy,
 * so the prompt and the positional argument cannot disagree about what a name is.
 *
 * @param value - What was typed.
 * @param parent - The directory the project would be created in, when that is known.
 * @param dir - What `--dir` named, if anything.
 * @param bin - What `--bin` named, if anything.
 * @returns What is wrong with it, or `undefined`.
 */
function typedNameProblem(
  value: string,
  parent: string | undefined,
  dir: string | undefined,
  bin: string | undefined
): string | undefined {
  const name = value.trim();
  return (
    nameProblem(name, bin) ??
    // in a workspace with no flag saying where, the directory is not settled yet
    (parent === undefined ? undefined : dirProblem(dir ?? join(parent, unscoped(name))))
  );
}

/**
 * Asks for the name, or takes the one that was given.
 *
 * An answer that would be refused cannot be submitted: the prompt shows why under
 * the field and waits. Empty is one of them, so there is no placeholder to
 * suggest a name nobody chose.
 */
async function askName(
  given: string | undefined,
  yes: boolean,
  parent: string | undefined,
  dir: string | undefined,
  bin: string | undefined
): Promise<string> {
  if (given !== undefined) {
    return given;
  }
  if (yes) {
    throw new CLIError(
      'A project name is required. Pass it as an argument, or drop --yes to be asked.'
    );
  }

  return (
    await textPrompt({
      message: 'What is it called?',
      validate: (value) => typedNameProblem(value, parent, dir, bin),
    })
  ).trim();
}

/**
 * Asks whether it is TypeScript, defaulting to yes.
 *
 * `--lang` answers it either way. It is an option with a value, as `--pm`, `--linter`
 * and `--syntax` are, because a flag is `false` when it is absent: "not passed" and
 * "TypeScript, please" were the same value, so only `--yes` could skip the question.
 */
export async function askLanguage(argv: Record<string, unknown>, yes: boolean): Promise<Language> {
  if (typeof argv.lang === 'string') {
    return argv.lang as Language;
  }
  if (yes) {
    return DEFAULTS.language;
  }

  return (await confirm({
    default: DEFAULTS.language === 'ts',
    message: 'Would you like to use TypeScript?',
  }))
    ? 'ts'
    : 'js';
}

/**
 * Asks whether there are subcommands, defaulting to yes.
 *
 * `--layout` answers it either way, as an option with a value for the reason
 * `--lang` is: a flag is `false` when absent, so nothing short of `--yes` could say
 * "several commands" and skip the question.
 */
export async function askLayout(argv: Record<string, unknown>, yes: boolean): Promise<Layout> {
  if (typeof argv.layout === 'string') {
    return argv.layout as Layout;
  }
  // a command to launch the app from is a command, so the question has been
  // answered: asking it anyway let somebody say "no, a single command" and then
  // fail with a guard from the scaffold after every question was answered
  if (typeof argv.tuiCommand === 'string') {
    return 'multi';
  }
  if (yes) {
    return DEFAULTS.layout;
  }

  return (await select({
    choices: [
      {
        hint: 'a commands/ directory, one file each',
        label: 'Yes, several commands',
        value: 'multi',
      },
      { hint: 'the app itself is the command', label: 'No, a single command', value: 'single' },
    ],
    message: 'Will it have subcommands?',
    value: DEFAULTS.layout,
  })) as Layout;
}

/**
 * Refuses the flag combinations that cannot mean anything, before anything is asked.
 *
 * This is the first thing `run` does, ahead of the name, so nothing has been
 * answered when it fires. Each is a flag that would otherwise be accepted and do
 * nothing -- which is how a typo becomes an app that is not what was asked for:
 *
 * - `--no-tui` beside `--tui`, `--tui-command` or `--syntax`, which each ask for
 *   the app it says there is none of.
 * - `--tui` beside `--tui-command`: the app itself or a command, and not both.
 *   The command used to win silently.
 * - `--tui-command` with `--layout single`, since there is no command to launch
 *   from. The message says what to pass instead, because the intent is clear and
 *   only the spelling is wrong. `--layout multi` beside it is redundant and is not
 *   an error.
 * - A command name that cannot be a file and a command at once, or that the
 *   runtime or the scaffold already owns.
 * - `--syntax` where nothing will be asked for a TUI at all: under `--yes`, with
 *   neither TUI flag. Interactively it is not refused here, because the answer to
 *   the question that follows may yet be yes.
 *
 * @param argv - The parsed options.
 * @param yes - Whether defaults are being taken.
 */
function checkTuiFlags(argv: Record<string, unknown>, yes: boolean): void {
  const command = argv.tuiCommand;
  const named = typeof command === 'string';

  if (argv.noTui && (argv.tui || named || argv.syntax !== undefined)) {
    throw new CLIError(
      `--no-tui says there is no full-screen app, and ${argv.tui ? '--tui' : named ? '--tui-command' : '--syntax'} asks for one.`
    );
  }
  if (argv.tui && named) {
    throw new CLIError(
      '--tui launches the full-screen app from the app itself and --tui-command from a command. Pass one of them.'
    );
  }

  if (named) {
    if (argv.layout === 'single') {
      throw new CLIError(
        '--tui-command needs a commands directory to put the command in, and --layout single has none. Use --layout multi, or --tui to launch the full-screen app from the app itself.'
      );
    }
    const problem = commandNameProblem(command);
    if (problem) {
      throw new CLIError(`${problem}: "${command}"`);
    }
  }

  if (argv.syntax !== undefined && yes && !argv.tui && !named) {
    throw new CLIError(
      '--syntax chooses how a full-screen app is written, and there is none. Add --tui.'
    );
  }
}

/**
 * Asks whether there is a full-screen app and where it is launched from.
 *
 * Nothing is the default, which is the one question here that is not "yes":
 * most CLIs are not full-screen apps, and one that is knows it. `--tui` is the
 * app itself and `--tui-command` is a command, and either answers the whole
 * question. Interactively, only a multi-command app is asked where, since a
 * single command has nowhere but itself.
 *
 * @param argv - The parsed options.
 * @param yes - Whether to take the default rather than asking.
 * @param layout - How the commands are arranged.
 * @param app - The app's name, which the question names.
 * @returns Where it is launched from, or `undefined` for none.
 */
export async function askTui(
  argv: Record<string, unknown>,
  yes: boolean,
  layout: Layout,
  app: string
): Promise<Tui | undefined> {
  if (typeof argv.tuiCommand === 'string') {
    return { at: 'command', command: argv.tuiCommand };
  }
  if (argv.tui) {
    return { at: 'root' };
  }
  // `--no-tui` is how a script that passes every flag but `--yes` says so, and says it
  // whatever the default is
  if (argv.noTui) {
    return undefined;
  }
  // what `--yes` takes, and what Enter alone means at the question: the same constant
  const include = yes
    ? DEFAULTS.tui
    : await confirm({ default: DEFAULTS.tui, message: 'Include a full-screen app (TUI)?' });
  if (!include) {
    return undefined;
  }
  // a single command has nowhere but itself, and `--yes` asks nothing further
  if (layout === 'single' || yes) {
    return { at: 'root' };
  }

  const where = (await select({
    choices: [
      { hint: 'running it with no command opens the app', label: app, value: 'root' },
      { hint: `${app} on its own shows help`, label: 'A command', value: 'command' },
    ],
    message: `Launch it from \`${app}\`, or from a command?`,
  })) as 'command' | 'root';

  if (where === 'root') {
    return { at: 'root' };
  }

  // no default: the name is the command somebody types every time they open the
  // app, so it is theirs to choose, and an empty answer cannot be submitted
  const command = (
    await textPrompt({
      message: 'What is the command called?',
      validate: (value) => commandNameProblem(value.trim()),
    })
  ).trim();

  return { at: 'command', command };
}

/**
 * Asks which template syntax, JSX by default, and only when there is an app to write.
 *
 * @param argv - The parsed options.
 * @param yes - Whether to take the default rather than asking.
 * @param tui - What `askTui()` answered.
 * @returns The syntax, or `undefined` when there is no full-screen app.
 */
export async function askSyntax(
  argv: Record<string, unknown>,
  yes: boolean,
  tui: Tui | undefined
): Promise<Syntax | undefined> {
  if (tui === undefined) {
    if (argv.syntax !== undefined) {
      // reached only interactively, by a `--syntax` and then a "no" to the app
      throw new CLIError(
        '--syntax chooses how a full-screen app is written, and none was asked for'
      );
    }
    return undefined;
  }
  if (typeof argv.syntax === 'string') {
    return argv.syntax as Syntax;
  }
  if (yes) {
    return DEFAULTS.syntax;
  }

  return (await select({
    choices: [
      { hint: 'typed props in an editor; built to run', label: 'JSX', value: 'jsx' },
      { hint: 'runs as it is, with no build', label: 'Sigil UI template', value: 'ui' },
    ],
    message: 'Which template syntax?',
    value: DEFAULTS.syntax,
  })) as Syntax;
}

/** Asks which linter, defaulting to oxlint. */
export async function askLinter(argv: Record<string, unknown>, yes: boolean): Promise<Linter> {
  if (typeof argv.linter === 'string') {
    return argv.linter as Linter;
  }
  if (yes) {
    return DEFAULTS.linter;
  }

  return (await select({
    choices: [
      { hint: 'fast, near-zero config', label: 'oxlint', value: 'oxlint' },
      { label: 'eslint', value: 'eslint' },
      { label: 'biome', value: 'biome' },
      { label: 'none', value: 'none' },
    ],
    message: 'Which linter would you like to use?',
    value: DEFAULTS.linter,
  })) as Linter;
}

/** Writes the files, making directories as it goes. */
function write(dir: string, files: readonly ScaffoldFile[]): void {
  for (const file of files) {
    const path = join(dir, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.contents, file.executable ? { mode: 0o755 } : undefined);
  }
}

/**
 * Runs a command in the new app, reporting rather than failing the scaffold.
 *
 * The files are already written by the time either of these runs, so a failed
 * `git init` or a failed install is not a reason to call the whole thing a
 * failure -- it is a reason to say which step to run by hand.
 *
 * @param cmd - The program.
 * @param argv - Its arguments.
 * @param cwd - Where to run it.
 * @param atRoot - Whether that is a workspace's root rather than the new app.
 */
function run(cmd: string, argv: string[], cwd: string, atRoot = false): void {
  const result = spawnSync(cmd, argv, {
    cwd,
    encoding: 'utf-8',
    env: spawnEnv(),
    shell: spawnShell(),
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    writeTo(
      process.stderr,
      `\n${cmd} ${argv.join(' ')} did not succeed; run it yourself in ${atRoot ? displayPath(cwd) : 'the new app'}.\n`
    );
  }
}

export default newApp;
