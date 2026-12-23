/**
 * `sigil new`: the files a new app starts as.
 *
 * A scaffold is a set of decisions somebody would otherwise make wrong once and
 * live with. The ones here are each written down where they are made, and two
 * are worth reading before the templates:
 *
 * ## An entry exports a schema; something else runs it
 *
 * `sigil build` reads the app's entry to find its `commands` -- it *parses* the
 * module rather than importing it, because importing would run the app -- so
 * the entry has to be a module whose default export is the schema and nothing
 * more. That leaves nothing to run during development, which is what `dev.ts`
 * is: it imports the schema and calls `main()`.
 *
 * Two files rather than one because there is no third option. A single module
 * that both exports a schema and calls `main()` when executed would need
 * `import.meta.main`, which node added in 22.18.0 and 24.2.0 and which is absent
 * on 23 and on 24.0 to 24.1, so the floor here (`>=22.19.0`) does not cover it.
 * The dev runner is deliberately *not* called `src/cli.ts`: `cli` is one of the names
 * discovery looks for, and a second entry candidate sitting beside the real one
 * is an ambiguity waiting for somebody to delete the wrong file.
 *
 * ## The tsconfig is not boilerplate
 *
 * `lib: ["esnext"]` and `types: ["node"]` are load-bearing rather than taste.
 * Without them `lib.dom` is included, which declares `setInterval(): number`
 * and shadows node's `NodeJS.Timeout` -- so an ejected spinner fails to compile
 * with `Property 'unref' does not exist on type 'number'`, on a component whose
 * source already writes `timer.unref?.()`. Nothing about the component is wrong
 * and nothing about it can fix it. Found by ejecting into a bare app and
 * type-checking it, which is the only way it surfaces before a user hits it.
 *
 * `jsx` and `jsxImportSource` are the same kind of line. JSX is the canonical
 * syntax for a template here, and an app that writes its first `.tsx` without
 * them gets TS17004 from its editor and from `sigil build`'s own type check --
 * so they are written the day the app is created rather than the day somebody
 * goes looking for why `<box>` is an error. The *bundle* is fine either way,
 * because the build hands rolldown the same import source; what these buy is the
 * editor and `tsc` agreeing with it rather than the build being right alone.
 */

import { agentInstructions } from './agents.ts';
import {
  component,
  componentPath,
  launcher,
  otherSyntaxCommand,
  type Syntax,
  tuiCommand,
  tuiTest,
  type Tui,
} from './tui.ts';

export { commandNameProblem, otherSyntaxCommand, SYNTAXES, type Syntax, type Tui } from './tui.ts';

/**
 * The languages an app can be written in, which is `--lang`'s `choices`.
 *
 * Declared here with the type for the reason `MANAGERS` is: the prompt, the flag
 * and the scaffold read one vocabulary.
 */
export const LANGUAGES = ['js', 'ts'] as const;

/** What the app is written in. */
export type Language = (typeof LANGUAGES)[number];

/**
 * The ways an app's commands can be arranged, which is `--layout`'s `choices`.
 *
 * Declared here with the type for the reason `LANGUAGES` and `MANAGERS` are.
 */
export const LAYOUTS = ['single', 'multi'] as const;

/** How its commands are arranged. */
export type Layout = (typeof LAYOUTS)[number];

/** Which linter it starts with, if any. */
export type Linter = 'biome' | 'eslint' | 'none' | 'oxlint';

/** Everything `new` needs to decide before it writes anything. */
/**
 * The package managers a scaffolded app can be set up with, best first.
 *
 * Three rather than every one there is, because each entry is a row in a prompt
 * somebody has to read. Adding one is this array.
 *
 * Declared here rather than in `new.ts`, which is where it started: the
 * scaffold reads the value -- the release workflow spells its install and test
 * commands with it -- and a vocabulary with two declarations is two answers to
 * what a package manager is. `new.ts` prompts with this list and `--pm`'s
 * `choices` is this list.
 */
export const MANAGERS = ['pnpm', 'vlt', 'npm'] as const;

/** One of the package managers a scaffolded app can be set up with. */
export type Manager = (typeof MANAGERS)[number];

/**
 * A package manager a scaffold's commands can be spelled for: the three above, and the two that
 * only a workspace already using them can ask for (SIG-1430).
 */
export type AnyManager = Manager | 'bun' | 'yarn';

/**
 * The pnpm major a pnpm app's release workflow installs when the developer's own
 * pnpm could not be read (`managerVersion`), since no runner image has one.
 *
 * A major rather than the latest, because the release is the one build nobody
 * gets to redo and a new major is where pnpm changes what a frozen install
 * accepts: 12 refuses the `6.0` lockfile pnpm 8 wrote, and 11 began holding a
 * lockfile to a minimum release age that 9 and 10 never checked. Measured on
 * this scaffold's own app, pnpm 12.18 takes a frozen install of the `9.0`
 * lockfile that 9.15, 10.34, 11.28 and 12.18 each write. It is the major this
 * repository is developed with, and `should install a pnpm this repository
 * uses` in `new.test.ts` fails when the two part.
 */
export const PNPM_MAJOR = 12;

/**
 * Whether `text` names one exact version, which is what a release workflow
 * installs and the only thing a `packageManager` field takes: `pnpm@12` is not a
 * version pnpm will switch to.
 *
 * Prereleases are let through, because a developer on a release candidate has a
 * `--version` that says so and a CI on the same candidate is the point.
 * Build metadata is not, since it is not part of what a registry resolves.
 *
 * @param text - What `--version` printed, trimmed.
 * @returns Whether it is `MAJOR.MINOR.PATCH` with an optional prerelease.
 */
export function isExactVersion(text: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(text);
}

/**
 * The actions the release workflow uses, each pinned to the commit its release
 * tag pointed at when this was written.
 *
 * A tag is mutable -- whoever holds the action's repository can move `v7` -- and
 * the release job runs the app's own `devDependencies` beside it, so a moved tag
 * is code the author never reviewed running where a release is made. A SHA is
 * what the tag resolved to, and the `# v` comment is how a person (and
 * Dependabot, which rewrites both together) reads it. The shared two are the
 * ones this repository's own workflows pin, and `.github/dependabot.yml` is
 * written beside the workflow because a pin is only safe if something moves it:
 * left alone, an app's release would age from the day it was scaffolded.
 *
 * Resolved with `gh api repos/<repo>/git/ref/tags/<tag>`, and a tag that points
 * at an annotated tag object would need dereferencing -- all three are commits.
 */
export const ACTIONS = {
  bun: {
    repo: 'oven-sh/setup-bun',
    sha: '0c5077e51419868618aeaa5fe8019c62421857d6',
    version: 'v2.2.0',
  },
  checkout: {
    repo: 'actions/checkout',
    sha: '3d3c42e5aac5ba805825da76410c181273ba90b1',
    version: 'v7.0.1',
  },
  node: {
    repo: 'actions/setup-node',
    sha: '949feb2413d6458794dcd2491c4babbbce0c15c1',
    version: 'v7.1.0',
  },
} as const;

/**
 * The vlt major a vlt app's release workflow installs when the developer's own
 * vlt could not be read, for the reason `PNPM_MAJOR` is a major.
 */
export const VLT_MAJOR = 1;

/**
 * The exact manager version a scaffold writes, when one was given for a pnpm or
 * vlt app.
 *
 * Asked in one place because two files read it -- the manifest's
 * `packageManager` and the workflow's install step -- and two readers of one
 * option disagreeing is how a CI comes to install one pnpm while the manifest
 * names another.
 */
function managerVersionOf(opts: ScaffoldOptions): string | undefined {
  const { manager, managerVersion } = opts;
  if ((manager !== 'pnpm' && manager !== 'vlt') || managerVersion === undefined) {
    return undefined;
  }
  if (!isExactVersion(managerVersion)) {
    throw new Error(
      `Expected an exact ${manager} version such as ${manager === 'pnpm' ? '12.21.0' : '1.10.1'}, got "${managerVersion}"`
    );
  }
  return managerVersion;
}

/** The `uses:` value for a pinned action: the SHA, and the release it is. */
function uses(action: (typeof ACTIONS)[keyof typeof ACTIONS]): string {
  return `${action.repo}@${action.sha} # ${action.version}`;
}

/**
 * The command that runs one of the app's scripts with arguments, spelled the way
 * `manager` takes them.
 *
 * Not one spelling, and measured rather than assumed on the three managers the
 * scaffold supports. **npm** and **vlt** need the `--`: without it a flag-shaped
 * argument -- `--help` -- is the manager's own, and `npm run dev --help` prints
 * npm's help. **pnpm** passes the `--` through to the script, so `pnpm run dev --
 * dash` starts the app with `-- dash` and the parser refuses `dash` as an extra
 * argument; it forwards what follows the script name without one.
 *
 * @param manager - The package manager the app was set up with.
 * @param script - The script's name.
 * @param args - What to hand the script.
 * @returns The command, for a person to run.
 */
export function runScript(manager: AnyManager, script: string, ...args: string[]): string {
  // bun and yarn forward what follows the script's name, as pnpm does
  const needs = manager === 'npm' || manager === 'vlt';
  const separator = needs && args.length > 0 ? ['--'] : [];
  return [manager, 'run', script, ...separator, ...args].join(' ');
}

export interface ScaffoldOptions {
  /** The language. */
  readonly language: Language;
  /** The layout. */
  readonly layout: Layout;
  /** The linter. */
  readonly linter: Linter;
  /**
   * The template syntax of the full-screen app, which only a `tui` has. JSX when
   * there is one and this is left out.
   */
  readonly syntax?: Syntax;
  /**
   * The package manager the app is being set up with.
   *
   * Read by the release workflow and nothing else: every script in the manifest
   * is manager-agnostic, and CI is the one place a command has to be spelled
   * with the manager's own name.
   */
  readonly manager: AnyManager;
  /** The package's name, which may be scoped. */
  readonly name: string;
  /**
   * What the executable is called, and so the schema's name. The package's name without its
   * scope when left out.
   */
  readonly bin?: string;
  /**
   * Whether the app is a package in a workspace (SIG-1430): no `packageManager` and no
   * `.github/`, which belong to the root.
   */
  readonly member?: boolean;
  /**
   * Whether the workspace's root has a `biome.json`, which makes a member's own one a nested
   * configuration that has to say it is not a root.
   */
  readonly nestedBiome?: boolean;
  /**
   * The exact pnpm or vlt the developer has, which is what a pnpm or vlt app's CI
   * installs.
   *
   * Written into the workflow's install step, and for pnpm as the manifest's
   * `packageManager`, so a release runs the manager that wrote the lockfile rather
   * than whatever is newest. Read by `new.ts` off `--version`; left out, because
   * there is no manager to ask or it did not answer with a version, the workflow
   * falls back to `PNPM_MAJOR` or `VLT_MAJOR`. Ignored for npm, and a value that
   * is not an exact version is refused rather than written.
   */
  readonly managerVersion?: string;
  /**
   * The version to ask for of `@ttylabs/sigil` and `@ttylabs/cli`.
   *
   * One field rather than two, because the two cannot differ: the toolchain
   * depends on the runtime at its own version and the release workflow
   * refuses a tag that does not match every package, so a scaffold asking for
   * different ones would be asking for a pair that was never published
   * together. They were two while `--link` existed, when each could be a
   * local path.
   */
  readonly version: string;
  /**
   * A full-screen app, and where it is launched from. Left out, there is none.
   *
   * It is a question about what a command does and not about how commands are
   * arranged, so it sits beside `layout` rather than being a value of it.
   */
  readonly tui?: Tui;
  /** The versions of the shared devDependencies, read off the toolchain. */
  readonly versions: Readonly<Record<string, string>>;
}

/**
 * Whether the app is one that has to be built to run.
 *
 * Node strips types and does not compile JSX, so an app with a JSX component
 * only ever runs as `sigil build` wrote it. That decides three things -- the
 * `dev` script, whether there is a `dev` runner, and what a JavaScript app's
 * vitest has to be told -- so it is asked in one place.
 */
function builtToRun(opts: ScaffoldOptions): boolean {
  return opts.tui !== undefined && (opts.syntax ?? 'jsx') === 'jsx';
}

/** The Biome a new app installs, and the version `biome.json`'s `$schema` names. */
const BIOME = '2.6.10';

/**
 * The TypeScript an eslint app is written with, which is **not** this
 * toolchain's.
 *
 * `typescript-eslint` reads the program through TypeScript's JavaScript API, and
 * 7.0 is the native port, which ships none until 7.1: `typescript-eslint`
 * declares `typescript: >=4.8.4 <6.1.0`, so `npm install` refuses the pair
 * (ERESOLVE) and `eslint` stopped with "typescript-eslint does not support TS
 * 7.0" where an install was forced. 6.0.3 is the newest it accepts, and it is a
 * compiler that has `tsc` and so keeps `sigil build`'s type check working, which
 * an npm alias to `@typescript/typescript6` would not -- that package ships
 * `tsc6`, and the build looks for `bin.tsc`. The other linters leave the
 * toolchain's own version alone.
 */
const ESLINT_TYPESCRIPT = '6.0.3';

/**
 * The linters, and the versions a new app asks for.
 *
 * Written here rather than read off this repository, which was the first
 * attempt and was wrong in a way worth recording: `oxlint` is a devDependency
 * of the *workspace root* and not of `@ttylabs/cli`, so the lookup answered
 * `undefined`, `JSON.stringify` dropped the key, and the scaffold wrote a
 * `lint` script for a tool it never installed. `eslint` and `biome` are not in
 * this repository at all and never will be, so there is nothing to read for
 * them either.
 *
 * Caret rather than exact where nothing else the scaffold writes depends on the
 * version, which is `oxlint`, `eslint` and `@eslint/js`: these are ranges on
 * tools whose releases this repository does not track, and pinning one means a
 * scaffold that hands out a version that was current the day it was written. The
 * app's own lockfile is what pins them. **Exact where something does**:
 * `@biomejs/biome`, because `biome.json` names the schema of that version and a
 * range would install a newer one than the file says; and the three an eslint
 * TypeScript app adds, `typescript-eslint`, `globals` and `typescript`, which
 * are written against one another (SIG-1109).
 *
 * `deps` takes the app's language, which decides what the linter needs.
 */
const LINTERS = {
  biome: {
    config: 'biome.json',
    deps: () => ({ '@biomejs/biome': BIOME }),
    script: 'biome check .',
  },
  eslint: {
    config: 'eslint.config.js',
    deps: (language: Language) => ({
      '@eslint/js': '^10.0.1',
      eslint: '^10.11.0',
      globals: '17.15.0',
      ...(language === 'ts'
        ? { typescript: ESLINT_TYPESCRIPT, 'typescript-eslint': '8.75.0' }
        : {}),
    }),
    script: 'eslint .',
  },
  none: undefined,
  oxlint: { config: '.oxlintrc.json', deps: () => ({ oxlint: '^1.85.0' }), script: 'oxlint' },
} as const satisfies Record<
  Linter,
  | { config: string; deps: (language: Language) => Record<string, string>; script: string }
  | undefined
>;

/** One file to write. */
export interface ScaffoldFile {
  /** Its contents. */
  readonly contents: string;
  /** Whether it needs the executable bit, where the platform has one. */
  readonly executable?: boolean;
  /** Its path, relative to the app root, with forward slashes. */
  readonly path: string;
}

/** A package name without its scope, which is what the directory and the bin default to. */
export function unscoped(name: string): string {
  return name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
}

/** What is wrong with one part of a name: a whole name, a scope, or what follows the scope. */
function partProblem(part: string): string | undefined {
  if (part.length === 0) {
    return 'A name is required';
  }
  if (part.startsWith('.') || part.startsWith('_')) {
    return 'A name cannot start with a dot or an underscore';
  }
  if (part !== part.toLowerCase()) {
    return 'A name must be lowercase';
  }
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(part)) {
    return 'A name may only hold lowercase letters, digits, dots, hyphens and underscores';
  }
  return undefined;
}

/**
 * What is wrong with an executable's name, if anything.
 *
 * The rule of a package name's own part, since it is a file name and a manifest key:
 * no uppercase, no leading dot or underscore, and nothing that needs escaping in a path. So
 * are `extension` and `extension.shared` refused: every app is scaffolded mountable, its
 * build writes the modules a host mounts as `extension.mjs` and `extension.shared.mjs`, and
 * the executable is named after the bin, so one called either could never be built
 * (SIG-994, SIG-1013).
 *
 * @param bin - The proposed name.
 * @returns What is wrong with it, or `undefined`.
 */
export function binProblem(bin: string): string | undefined {
  const problem = partProblem(bin);
  if (problem) {
    return problem;
  }
  return bin === 'extension' || bin === 'extension.shared'
    ? 'The name is reserved for the module a host mounts, which the executable would be written over'
    : undefined;
}

/**
 * What is wrong with a package name, if anything: npm's own rule, minus the parts that do not
 * apply to something being created. It may be scoped, `@acme/cli`.
 *
 * Asked of a typed name by the prompt as well as of an argument, which is why it lives here and
 * not in the command.
 *
 * @param name - The proposed name.
 * @param bin - The executable's name, when one was given. Without it the name's own unscoped
 *   part is the executable, and has to be usable as one.
 * @returns What is wrong with it, or `undefined`.
 */
export function nameProblem(name: string, bin?: string): string | undefined {
  if (name.length > 214) {
    return 'A name must be 214 characters or fewer';
  }
  let rest = name;
  if (name.startsWith('@')) {
    const scoped = /^@([^/]*)\/([^/]*)$/.exec(name);
    if (!scoped) {
      return 'A scoped name is written @scope/name';
    }
    const problem = partProblem(scoped[1] as string);
    if (problem) {
      return problem;
    }
    rest = scoped[2] as string;
  }
  return partProblem(rest) ?? (bin === undefined ? binProblem(rest) : undefined);
}

/**
 * What a new app says it does, in both places that say so.
 *
 * The schema's `desc` and the manifest's `description` are one sentence, from
 * here, because a host lists a mounted extension by the manifest's without
 * importing it -- the schema's counts only once the module has loaded -- so an
 * app whose manifest said `""` showed a blank line in its host's help (SIG-994).
 * `name` is validated to hold nothing a string literal needs escaped.
 *
 * @param name - The app's name.
 * @returns The text, for the author to replace.
 */
export function appDesc(name: string): string {
  return `What ${name} does`;
}

/** The extension the app's modules take. */
function ext(language: Language): string {
  return language === 'ts' ? 'ts' : 'js';
}

/** The app's manifest. */
function manifest(opts: ScaffoldOptions): string {
  const { language, linter, name, version, versions } = opts;
  const bin = opts.bin ?? unscoped(name);
  // only pnpm reads a `packageManager` field: corepack refuses `vlt` there
  const exactPnpm = opts.member || opts.manager !== 'pnpm' ? undefined : managerVersionOf(opts);

  const scripts: Record<string, string> = {
    build: 'sigil build',
    check: 'sigil check',
    // a JSX app is built and the bundle run, since Node cannot load a `.tsx`;
    // `sigil build` type-checks on the way, so the loop is also the check. `--quiet`
    // because the size tables it prints are ~25 lines before every run of the app
    dev: builtToRun(opts)
      ? `sigil build --quiet && node dist/${bin}.mjs`
      : `node dev.${ext(language)}`,
    // the runtime it embeds is asked for when this runs, and the release workflow
    // names `--runtime bun` on its own command line: CI cannot be asked, and
    // nothing in `sigil.json` says one (see the comment on that file below)
    package: 'sigil package',
  };

  const devDependencies: Record<string, string> = {
    '@ttylabs/cli': version,
    vitest: versions.vitest as string,
  };
  scripts.test = 'vitest run';

  if (language === 'ts') {
    devDependencies['@types/node'] = versions['@types/node'] as string;
    devDependencies.typescript = versions.typescript as string;
    scripts['type-check'] = 'tsc --noEmit';
  }

  const lint = LINTERS[linter];
  if (lint) {
    Object.assign(devDependencies, lint.deps(language));
    scripts.lint = lint.script;
  }

  // the check that a script never names a tool nothing installs. The first
  // version of this read the versions off a manifest that did not have them,
  // and `JSON.stringify` drops an undefined value rather than complaining --
  // so the manifest was wrong in a way only running it could show
  for (const [dep, spec] of Object.entries(devDependencies)) {
    if (typeof spec !== 'string' || spec.length === 0) {
      throw new Error(
        `No version to write for ${dep}, so the manifest would name it and not install it`
      );
    }
  }

  // exact versions rather than ranges, which is the rule this toolchain's own
  // repository keeps and for the reason it records: a range means a fresh
  // install and an old lockfile can resolve to different trees, with nothing
  // in the diff to point at
  return `${JSON.stringify(
    {
      bin: { [bin]: `./dist/${bin}.mjs` },
      dependencies: { '@ttylabs/sigil': version },
      description: appDesc(bin),
      devDependencies: sorted(devDependencies),
      engines: { node: '>=22.19.0' },
      name,
      ...(exactPnpm === undefined ? {} : { packageManager: `pnpm@${exactPnpm}` }),
      // the runtime a host may share with this app's shared form, which the key below
      // names: a range, because it is what a host's own version is asked against, and
      // `^` of the version scaffolded with, so the next minor of a 0.x is a mismatch
      peerDependencies: { '@ttylabs/sigil': `^${version}` },
      private: true,
      scripts: sorted(scripts),
      // the key a host reads to recognise a mountable app without importing it,
      // naming the file `sigil build` writes beside the bundle. Every app has it
      // and deleting it is the opt-out; written here and only checked by the
      // build afterwards, which never rewrites a manifest
      // and a second form of it that leaves the runtime to the host (SIG-1013)
      sigil: { extension: './dist/extension.mjs', shared: './dist/extension.shared.mjs' },
      type: 'module',
      version: '0.0.0',
    },
    undefined,
    2
  )}\n`;
}

/**
 * An object with its keys in order, so a generated file is stable.
 *
 * In code-unit order, which is `sort()` with no comparator, rather than by
 * `localeCompare`: that reads the process locale, so the manifest a new app
 * commits as its first file could come out in a different order on a machine
 * set to a different language. No key written today is one two collations
 * disagree about, so the bytes have not moved; a key they did disagree about
 * would have moved them silently. It is `sortKeys()`'s idiom in
 * `reference/snapshot.ts`, for the same reason.
 *
 * @param record - The keys and their values.
 * @returns The same record, keys sorted.
 */
export function sorted(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key] as string])
  );
}

/** The TypeScript config, whose `lib`, `types` and `jsx` are load-bearing. */
function tsconfig(opts: ScaffoldOptions): string {
  return `${JSON.stringify(
    {
      compilerOptions: {
        allowImportingTsExtensions: true,
        // JSX is the canonical syntax, so a `.tsx` has to type-check the day it
        // is written rather than after somebody finds these two lines. Without
        // `jsx` it is TS17004 -- "Cannot use JSX unless the '--jsx' flag is
        // provided" -- and with `jsx` but no `jsxImportSource` it is TS2875,
        // "This JSX tag requires the module path 'react/jsx-runtime' to exist",
        // which is a package a sigil app does not have. So it is the pair or
        // neither. Both verified against the app's own tsc.
        // `sigil build` supplies the same import source to the bundler, so what
        // this buys is the editor and `tsc` agreeing with the build rather than
        // the build working alone
        jsx: 'react-jsx',
        jsxImportSource: '@ttylabs/sigil',
        // `esnext` and `node` rather than the defaults, and not as taste:
        // lib.dom declares setInterval(): number, which shadows node's
        // NodeJS.Timeout and makes an ejected spinner fail to compile
        lib: ['esnext'],
        module: 'nodenext',
        moduleResolution: 'nodenext',
        noEmit: true,
        skipLibCheck: true,
        strict: true,
        target: 'esnext',
        types: ['node'],
        verbatimModuleSyntax: true,
      },
      // `test` and the runner config are in, which is what makes
      // `tsc --noEmit` -- and therefore `sigil build`, which type-checks with
      // this file -- see a type error in a test. A build that passes over the
      // tests is one that disagrees with the editor about what compiles
      include: builtToRun(opts)
        ? ['src', 'test', 'vitest.config.ts']
        : ['src', 'test', 'dev.ts', 'vitest.config.ts'],
    },
    undefined,
    2
  )}\n`;
}

/** The dev runner: the half of the app that actually starts it. */
function devRunner(opts: ScaffoldOptions): string {
  const from = opts.language === 'ts' ? './src/index.ts' : './src/index.js';

  return `#!/usr/bin/env node
// Runs the app from source, with nothing compiled.
//
// \`src/index\` exports the schema and does not run it, because \`sigil build\`
// *parses* that module to find the commands rather than importing it --
// importing would run the app. So starting it is this file's job.
import { main } from '@ttylabs/sigil';
import schema from '${from}';

await main({ schema });
`;
}

/** The schema, in whichever layout was chosen. */
function entry(opts: ScaffoldOptions): string {
  const { language, layout, name, tui } = opts;
  const typed = language === 'ts';
  const syntax = opts.syntax ?? 'jsx';
  // what the schema's own `run` is, when the app is launched from the app itself
  const opensApp =
    tui?.at === 'root'
      ? `\n${launcher(language, `./${componentPath(language, syntax).slice('src/'.length)}`)}`
      : '';

  if (layout === 'single' && tui !== undefined) {
    // the app *is* the screen, so there is no greeting beside it to keep: a root
    // `run` that opened the screen and also took a `who` would be two programs
    return `${header(name)}
export default {
  name: '${name}',
  desc: '${appDesc(name)}',
${opensApp}};
`;
  }

  if (layout === 'single') {
    return `${header(name)}
export default {
  name: '${name}',
  desc: '${appDesc(name)}',
  args: [{ name: '[who]', desc: 'Who to greet' }],
  options: {
    '-v, --verbose': { desc: 'Say more', type: 'bool' },
  },

  run({ argv }${typed ? ': { argv: { who?: string; verbose: boolean } }' : ''}) {
    process.stdout.write(\`hello \${argv.who ?? 'world'}\\n\`);
  },
};
`;
  }

  return `${header(name)}
export default {
  name: '${name}',
  desc: '${appDesc(name)}',
  options: {
    '-v, --verbose': { desc: 'Say more', type: 'bool' },
  },

  // What './commands' below is relative to. Without it the runtime would
  // resolve that path from whatever directory the CLI was *run* in, while
  // \`sigil build\` resolves it from this file -- so the same line would mean
  // two different things. Naming the directory keeps 'commands' a plain string
  // that the build can still read without running anything.
  baseDir: import.meta.dirname,

  // A directory of commands: every module inside is a command named after its
  // file, and a subdirectory is a command with subcommands of its own. Nothing
  // is imported until argv names it.
  commands: './commands',
${opensApp}};
`;
}

/** The comment at the top of the entry, which is where the shape is explained. */
function header(name: string): string {
  return `// ${name}'s schema.
//
// Exported rather than run: \`sigil build\` reads this module without importing
// it, so anything here that *did* something would happen at build time. \`dev\`
// is what starts the app.`;
}

/** The one example command, in the multi-command layout. */
function exampleCommand(language: Language): string {
  const typed = language === 'ts';

  return `// \`${'${bin}'} hello\` -- one command per file, named after the file.
export default {
  desc: 'Say hello',
  args: [{ name: '[who]', desc: 'Who to greet' }],

  run({ argv }${typed ? ': { argv: { who?: string } }' : ''}) {
    process.stdout.write(\`hello \${argv.who ?? 'world'}\\n\`);
  },
};
`;
}

/**
 * The eslint config: `dist` ignored, the recommended rules, Node's globals, and
 * every extension the scaffold writes matched.
 *
 * A flat config matches `.js`, `.mjs` and `.cjs` on its own and nothing else,
 * so a `.ts`, `.tsx` or `.jsx` was never linted -- `--print-config` answered
 * `undefined` for one -- and Node's globals are not in `js.configs.recommended`,
 * so `process` was `no-undef` in the app's own first command. A `.jsx` is only
 * parsed with `ecmaFeatures.jsx`; `typescript-eslint` handles `.tsx` by itself.
 *
 * @param language - The app's language: TypeScript adds the parser and its rules.
 * @returns The file's contents.
 */
function eslintConfig(language: Language): string {
  const ts = language === 'ts';
  return `import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
${ts ? "import tseslint from 'typescript-eslint';\n" : ''}
export default defineConfig([
  { ignores: ['dist'] },
  js.configs.recommended,
${ts ? '  tseslint.configs.recommended,\n' : ''}  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    languageOptions: {
      globals: globals.node,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
]);
`;
}

/** The linter's config, where there is one. */
function linterConfig(
  linter: Linter,
  language: Language,
  nestedBiome = false
): ScaffoldFile | undefined {
  if (linter === 'oxlint') {
    return {
      contents: `${JSON.stringify(
        { categories: { correctness: 'error', suspicious: 'warn' }, ignorePatterns: ['dist'] },
        undefined,
        2
      )}\n`,
      path: LINTERS.oxlint.config,
    };
  }

  if (linter === 'eslint') {
    return {
      contents: eslintConfig(language),
      path: LINTERS.eslint.config,
    };
  }

  if (linter === 'biome') {
    return {
      contents: `${JSON.stringify(
        {
          $schema: `https://biomejs.dev/schemas/${BIOME}/schema.json`,
          ...(nestedBiome ? { root: false } : {}),
          // the scaffold's imports are in this repository's oxfmt order, which
          // `new-tui.test.ts` holds the templates to and Biome sorts differently
          assist: { actions: { source: { organizeImports: 'off' } } },
          files: { includes: ['**', '!dist', '!vlt-lock.json'] },
          formatter: { indentStyle: 'space', indentWidth: 2, lineWidth: 100 },
          javascript: { formatter: { quoteStyle: 'single', trailingCommas: 'es5' } },
          json: { formatter: { expand: 'always' } },
          linter: { enabled: true },
          yaml: { formatter: { quoteStyle: 'single' } },
        },
        undefined,
        2
      )}\n`,
      path: LINTERS.biome.config,
    };
  }

  return undefined;
}

/**
 * The release workflow, which is the half of packaging a scaffold can supply.
 *
 * `sigil package` produces binaries for a machine; a release is every target at
 * once, attached to a tag, which is CI's job. It is scaffolded rather than
 * documented because the app owns its own CI -- the same argument that puts the
 * command tree in the app's directory rather than in a manifest -- and because
 * the one-job shape is not obvious: it exists only because Bun cross-compiles,
 * and the Node equivalent is a matrix.
 *
 * The runtime is named on the command line, `--runtime bun`, and not in
 * `sigil.json`: CI cannot be asked which one, and a `package.runtime` written
 * there would mean the question `sigil package` asks on a laptop arrived
 * already answered. The comment block says what to change for Node, because a
 * workflow that silently only works one way is worse than one that explains
 * itself.
 *
 * @param opts - What was chosen: the app's name, which is also its bin, and the
 *   manager and its version, which its commands are spelled with.
 * @returns The workflow.
 */
function releaseWorkflow(opts: ScaffoldOptions): string {
  // only a standalone project has one, and it is set up with one of `MANAGERS`
  const { name } = opts;
  const manager = opts.manager as Manager;
  // `--ignore-scripts` on the install: the job runs the app's own
  // devDependencies, so a dependency's `postinstall` would otherwise run beside
  // a token that can write to the repository. vlt has no such flag because it
  // has nothing to turn off -- `vlt install` leaves a package's lifecycle
  // scripts unrun and says `run "vlt build" to complete the install`, measured
  // on 1.1.1 and again on 1.8.2 with a dependency whose `postinstall` writes a
  // file.
  const install =
    manager === 'npm'
      ? 'npm ci --ignore-scripts'
      : manager === 'pnpm'
        ? 'pnpm install --frozen-lockfile --ignore-scripts'
        : 'vlt install --frozen-lockfile';

  // npm ships with Node, and that is the only one of the three a runner has:
  // the macOS images list npm and Yarn under Package Management and neither
  // pnpm nor corepack, and the Node 26 `setup-node` installs carries no
  // corepack either. The workflow ran `vlt install` and then `pnpm install` on
  // a runner where nothing had installed them -- so the release failed at
  // "Install dependencies" on its first tag, and for pnpm that is the default
  // path. Spelled as a step rather than left to the reader, because this file
  // is what a scaffold is for.
  const exact = managerVersionOf(opts);
  const pnpmWhy =
    exact === undefined
      ? `      # pinned to a major so that a release cannot change pnpm under you; move it
      # when you move the pnpm that writes pnpm-lock.yaml`
      : `      # the pnpm that wrote pnpm-lock.yaml when this was scaffolded, and the one
      # \`packageManager\` in package.json names, so a release cannot change pnpm
      # under you; move both when you move your pnpm`;
  const vltWhy =
    exact === undefined
      ? `      # pinned to a major so that a release cannot change vlt under you; move it
      # when you move the vlt that writes vlt-lock.json`
      : `      # the vlt that was on this machine when this was scaffolded, so a release
      # cannot change vlt under you; move it when you move yours`;
  // vlt's own package has no install script, so none has to be allowed; pnpm's
  // does, and is what puts its binary in place
  const step =
    manager === 'vlt'
      ? `${vltWhy}
      - name: Install vlt
        run: npm install --global --ignore-scripts vlt@${exact ?? VLT_MAJOR}`
      : manager === 'pnpm'
        ? `${pnpmWhy}
      # \`--allow-scripts\` is what npm 11 wants to be told before it will run
      # pnpm's own install script
      - name: Install pnpm
        run: npm install --global --allow-scripts=pnpm pnpm@${exact ?? PNPM_MAJOR}`
        : undefined;
  const setup = step === undefined ? '' : `\n${step}\n`;
  const test = `${manager} run test`;
  const run = manager === 'npm' ? 'npx' : manager === 'pnpm' ? 'pnpm exec' : 'vlt exec';
  const targets = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'windows-x64'];

  return `# Build a binary for every target and attach them to a GitHub release.
#
# Triggered by a version tag, so a release is \`git tag v1.2.3 && git push --tags\`.
#
# This is one job because it packages with Bun, which cross-compiles: all five
# binaries are produced on one runner. That runner is a **Mac**, and it is the
# one line here that is not a free choice: \`sigil package\` signs every darwin
# binary it writes, because an unsigned -- or invalidly signed -- one is killed
# before it runs a line on Apple Silicon, and \`codesign\` ships only with
# macOS. Bun cross-compiles to Linux and Windows from a Mac just as happily, so
# macOS builds all five where Ubuntu could not build two of them.
#
# Switching to \`--runtime node\` means a matrix instead -- a Node single
# executable is built by the node it embeds, so each target has to be built on
# its own machine.
#
# A version can be pinned -- \`--runtime bun@1.3.14\` -- and sigil fetches it if
# the runner has not got it, which is what makes a release reproducible. Left
# unpinned it uses whatever \`setup-bun\` installed.
#
# Every action is pinned to a commit SHA, with the release it is in a comment,
# because a tag can be moved and this job runs your devDependencies beside a
# token that can write to the repository. \`.github/dependabot.yml\` bumps the
# SHAs and the comments together. For the same reason the install skips
# lifecycle scripts, the checkout leaves no credentials in \`.git\`, and the
# token is handed to the one step that uses it rather than to the job.
#
# What is deliberately not here: notarization. An unsigned macOS binary that
# somebody downloads is blocked by Gatekeeper whatever this workflow does, and
# getting past it needs an Apple Developer ID and a \`notarytool\` step with
# secrets this scaffold cannot invent. \`sigil package --sign <identity>\` is
# where the identity goes once you have one.
name: Release

on:
  push:
    tags:
      - 'v*'

permissions:
  contents: write

jobs:
  release:
    name: Release
    runs-on: macos-latest

    steps:
      - name: Checkout repository
        uses: ${uses(ACTIONS.checkout)}
        with:
          persist-credentials: false

      - name: Use Node.js
        uses: ${uses(ACTIONS.node)}
        with:
          node-version: 26

      - name: Use Bun
        uses: ${uses(ACTIONS.bun)}
${setup}
      - name: Install dependencies
        run: ${install}

      # the tests before the binaries, because a release is the one build
      # nobody gets to redo
      - name: Test
        run: ${test}

      - name: Package
        run: |
          ${run} sigil package --runtime bun${targets.map((target) => ` \\\n            --target ${target}`).join('')}

      - name: Create the release
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          gh release create "$GITHUB_REF_NAME" \\
            --title "$GITHUB_REF_NAME" \\
            --generate-notes${targets
              .map(
                (target) =>
                  ` \\\n            release/${name}-${target}${target.startsWith('windows') ? '.exe' : ''}`
              )
              .join('')}
`;
}

/**
 * The Dependabot config that keeps the release workflow's pins current.
 *
 * Written because the pins are: a commit SHA is frozen at the moment it is
 * scaffolded, so without something moving it the workflow ages from its first
 * day -- and an action that is never updated is its own exposure. Dependabot
 * reads the `# v` comment beside a SHA and rewrites both. Only
 * `github-actions` is listed: the app's own dependencies are the author's
 * policy, and this file is not the place to set one for them.
 *
 * @returns The file.
 */
function dependabotConfig(): string {
  return `# Keeps the actions in .github/workflows pinned to a commit SHA current: each
# pull request moves a SHA and the version comment beside it together.
version: 2
updates:
  - package-ecosystem: 'github-actions'
    directory: '/'
    schedule:
      interval: 'weekly'
`;
}

/**
 * The vitest config, whose one option is the one an author hits on day one.
 *
 * `disableConsoleIntercept` is not taste. vitest replaces `console.log` and
 * friends so that it can attribute output to the test that wrote it, and a
 * command that writes through `console` then reaches the reporter rather than
 * `runCommand()`'s capture -- so `ran.out` is empty for a command that is
 * working perfectly, which reads as the helper being broken. Turning it off
 * means `console.log` goes to `process.stdout.write`, which is what
 * `runCommand()` patches and what a real run uses.
 *
 * @returns The config.
 */
function vitestConfig(opts: ScaffoldOptions): string {
  // A TypeScript app says where its JSX comes from in `tsconfig.json`, and vite
  // reads it there. A JavaScript app has no tsconfig -- the build supplies the
  // import source itself -- so the runner has to be told the same thing, or a
  // `.jsx` under test is a `react/jsx-runtime` import that is not there.
  const jsx =
    opts.language === 'js' && builtToRun(opts)
      ? `  oxc: { jsx: { importSource: '@ttylabs/sigil', runtime: 'automatic' } },
`
      : '';

  return `import { defineConfig } from 'vitest/config';

export default defineConfig({
${jsx}  test: {
    // \`runCommand()\` captures \`process.stdout.write\`, which is what \`main()\`
    // and \`console.log\` both go through. vitest replaces the \`console\` methods
    // by default so it can attribute output to a test, and then a command's
    // \`console.log\` reaches the reporter instead of the capture -- so
    // \`ran.out\` comes back empty for a command that works.
    disableConsoleIntercept: true,
  },
});
`;
}

/**
 * The one test a new app starts with.
 *
 * It exists because the knowledge in it is not derivable from outside the
 * framework. Two things in particular:
 *
 * - `runCommand()` runs the app through the **real** `main()` and reads back
 *   what it wrote, what it parsed and how it exited. `main()` writes to the
 *   process and sets `process.exitCode`, which is right for a bin script and
 *   useless to a test.
 * - A test runner's streams are **pipes**: no `isTTY`, no `columns`. So
 *   everything that asks about a destination gets the same answer -- not a
 *   terminal, no colour, the fallback width -- and a suite can be green while
 *   saying nothing about what a user's terminal gets. `runOnTerminal()` is how
 *   to ask the other question, and the comment here is where somebody finds out
 *   that they should.
 *
 * @param opts - What was chosen.
 * @returns The file.
 */
function appTest(opts: ScaffoldOptions): string {
  const { language, layout, name } = opts;
  // relative to `test/`, which is where this lands -- `dev` is at the root and
  // its specifier is a different one
  const from = language === 'ts' ? '../src/index.ts' : '../src/index.js';

  const body =
    layout === 'single' && opts.tui
      ? `  it('describes itself', async () => {
    // \`--help\` is the one thing to run through \`runCommand()\` here: the schema's
    // own \`run\` opens the full-screen app, which needs a terminal and is tested
    // over a fake one in \`tui.test\` instead
    const ran = await runCommand({ argv: ['--help'], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toContain('${name}');
  });
`
      : layout === 'multi'
        ? `  it('greets', async () => {
    const ran = await runCommand({ argv: ['hello', 'world'], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toBe('hello world\\n');
  });

  it('parses what the command declared', async () => {
    const ran = await runCommand({ argv: ['hello', 'everyone'], schema });

    // the values the command's \`run()\` was handed, which is usually what a
    // test about an option really wants to assert
    expect(ran.argv.who).toBe('everyone');
  });
`
        : `  it('greets', async () => {
    // the schema *is* the command in this layout, so there is no subcommand to
    // name: \`main()\` dispatches the \`run\` on the schema itself
    const ran = await runCommand({ argv: ['world'], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toBe('hello world\\n');
  });

  it('parses what the schema declared', async () => {
    const ran = await runCommand({ argv: ['everyone'], schema });

    // the values the \`run()\` was handed, which is usually what a test about an
    // option really wants to assert
    expect(ran.argv.who).toBe('everyone');
  });

  it('describes itself', async () => {
    const ran = await runCommand({ argv: ['--help'], schema });

    expect(ran.code).toBe(0);
    expect(ran.out).toContain('${name}');
  });
`;

  return `// What a new app starts with, and why each piece is here.
//
// \`runCommand()\` runs the app through the real \`main()\` -- the same function
// \`dev\` calls and the same one the built binary calls -- and hands back the exit
// code, stdout, stderr and the parsed values. \`main()\` writes those to the
// process rather than returning them, which is right for a bin script and
// useless here.
//
// \`argv\` is worth passing every time: left out, \`main()\` reads
// \`process.argv\`, which under a test runner is the runner's own arguments.
//
// One thing this file cannot tell you, and it is the reason \`@ttylabs/sigil/testing\`
// exists: **a test runner's streams are pipes.** They have no \`isTTY\` and no
// \`columns\`, so anything that asks about where it is writing gets the same
// answer -- not a terminal, no colour, the fallback width. That is the one case
// that cannot fail, so a suite of these can be entirely green and say nothing at
// all about what somebody's terminal gets. \`runOnTerminal()\` from the same
// subpath runs the built binary in a child whose streams claim to be a terminal,
// which is how to test the other half.
import { runCommand } from '@ttylabs/sigil/testing';
import { describe, expect, it } from 'vitest';
import schema from '${from}';

describe('${name}', () => {
${body}});
`;
}

/** The README, which is the only place the next steps are written down. */
function readme(opts: ScaffoldOptions, title: string): string {
  const { language, layout, name, tui } = opts;
  const e = ext(language);
  const syntax = opts.syntax ?? 'jsx';
  const built = builtToRun(opts);
  const run = (script: string, ...args: string[]): string =>
    runScript(opts.manager, script, ...args);

  const start =
    tui?.at === 'root'
      ? `${run('dev')}   # opens the full-screen app\n${run('dev', '--help')}`
      : tui
        ? `${run('dev', tui.command)}   # opens the full-screen app\n${run('dev', '--help')}`
        : `${run('dev', '--help')}\n${run('dev', 'hello', 'world')}`;

  // what is in the tree, one line each, and aligned. The runner is not there
  // for a JSX app because there is not one
  const rows: [string, string][] = [
    [`src/index.${e}`, "the schema: the app's name, its options, and where its commands are"],
  ];
  if (layout === 'multi') {
    rows.push(['src/commands/', 'one command per file, loaded only when argv names it']);
  }
  if (tui) {
    rows.push([
      componentPath(language, syntax),
      'the full-screen app: a component and its stylesheet, imported only when it is run',
    ]);
  }
  if (!built) {
    rows.push([`dev.${e}`, 'runs it from source']);
  }
  const width = Math.max(...rows.map(([path]) => path.length)) + 2;
  const tree = rows.map(([path, what]) => `${path.padEnd(width)}${what}`).join('\n');

  const screen = tui
    ? `
## The full-screen app

${
  tui.at === 'root'
    ? `\`${name}\` with no command opens it, and \`${name} --help\` is still a CLI's help.`
    : `\`${name} ${tui.command}\` opens it, and \`${name}\` on its own shows help.`
}
It is a command like any other, so flags work, and without a terminal -- piped
into \`cat\`, say -- it refuses with one line and exits \`1\`. \`q\` quits with \`0\`
and Ctrl-C with \`130\`.

${
  built
    ? `It is written in JSX, which Node cannot run, so the \`dev\` script builds first
(\`sigil build\`, which type-checks) and then runs the bundle. The Sigil UI template
(the \`ui\` tag) is the alternative that needs no build, and this writes the same app
in it:

\`\`\`sh
${otherSyntaxCommand({ language, layout, linter: opts.linter, manager: opts.manager, name, syntax, tui })}
\`\`\``
    : `It is written in the Sigil UI template (the \`ui\` tag), which Node runs as it is,
so there is nothing to build between an edit and the \`dev\` script. JSX is the
alternative, whose props an editor checks and which is built to run, and this
writes the same app in it:

\`\`\`sh
${otherSyntaxCommand({ language, layout, linter: opts.linter, manager: opts.manager, name, syntax, tui })}
\`\`\``
}

\`<name>\` is a new directory, so give it a name of its own and run it from the
folder that holds this app, not from inside it.

\`test/tui.test.${e}\` runs it over a fake terminal, presses keys, and reads the
screen back as text. It is the test to copy for the next screen.
`
    : '';

  return `# ${title}

A CLI built with [sigil](https://github.com/cb1kenobi/sigil).

## Getting started

\`\`\`sh
${start}
\`\`\`

\`${run('build')}\` bundles it into \`dist/${name}.mjs\`, which depends on nothing.
A built app hides a crash's details behind one line, so a bug does not show its stack
to the person running it; \`"crashes": "stack"\` in \`sigil.json\` shows them.

## Mounting it in another app

Another sigil app can mount this one as a command. \`package.json\` says so with
\`"sigil": { "extension": "./dist/extension.mjs" }\`, and \`${run('build')}\` writes that
file beside the bundle: importing it runs nothing, and what it exports is a function
returning this app's schema. Delete the key to opt out, and keep it pointing at that
file otherwise, since \`sigil check\` warns when it does not. \`"shared"\` names a second
form, \`dist/extension.shared.mjs\`, that leaves \`@ttylabs/sigil\` to the host: an app that
bundles this one uses it when its runtime satisfies \`peerDependencies\`, and holds one
runtime instead of two. \`npm install @ttylabs/sigil@<version>\` removes that peer range,
printing \`Removing peerDependencies.@ttylabs/sigil in favor of dependencies.@ttylabs/sigil\`, and
\`sigil check\` then warns about \`"shared"\`: put it back as
\`"peerDependencies": { "@ttylabs/sigil": "^<version>" }\`. Do not build with
\`--bin\`: an executable of your own calls \`main()\` itself and cannot be mounted.
\`sigil package\` ignores the key, since extensions stay outside packaged binaries.

## Layout

\`\`\`
${tree}
\`\`\`
${screen}
## Components

The spinner, progress bar, table and prompts are in \`@ttylabs/sigil/components\`
and need nothing installed. Import each from the subpath named after it, which
loads that component and not the rest:

\`\`\`js
import { createSpinner } from '@ttylabs/sigil/components/spinner';
\`\`\`

To restyle one, write an ordinary rule against the classes it draws with — that
keeps it up to date. \`sigil add <component>\` copies the source into
\`src/components/\` when the structure or the behaviour has to change, and what
lands there stops following the framework.
`;
}

/**
 * Every file a new app starts as.
 *
 * Returned rather than written, so that `new` can show the tree before it
 * creates anything -- the same split `add` makes, and for the same reason: the
 * showing and the doing must not be two walks that agree for now.
 *
 * @param options - What was chosen.
 * @returns The files, in the order they would be written.
 */
export function scaffold(options: ScaffoldOptions): ScaffoldFile[] {
  // every file but the manifest and the two headings means the command when it says a name
  const opts = { ...options, name: options.bin ?? unscoped(options.name) };
  const e = ext(opts.language);
  const files: ScaffoldFile[] = [
    { contents: manifest(options), path: 'package.json' },
    { contents: readme(opts, options.name), path: 'README.md' },
    // what a coding agent reads first: the block Getting started tells everyone
    // else to paste in, which points it at the skills both packages ship. Claude
    // Code reads `CLAUDE.md` rather than `AGENTS.md`, so that file is one import
    // of the other -- the arrangement this repository uses for itself
    { contents: `# ${options.name}\n\n${agentInstructions(opts.version)}`, path: 'AGENTS.md' },
    { contents: '@AGENTS.md\n', path: 'CLAUDE.md' },
    { contents: 'node_modules\ndist\nrelease\n', path: '.gitignore' },
    // written rather than left to the convention: a scaffold is exactly where
    // a project's conventions should be explicit, and it is what stops
    // `sigil add` having to guess and print a guess
    {
      // **No** `package.runtime` here, deliberately, and it was written for one
      // release and was a bug. `sigil package` asks when nothing has named a
      // runtime -- so writing one meant the question arrived already answered,
      // the picker never fired, and an author with no Bun on their machine got
      // `bun is not installed` for an app they had never been asked about.
      //
      // The release workflow names it on its own command line instead, which is
      // where it has to live anyway: CI cannot be asked, and that file installs
      // Bun itself so the answer is correct there whatever the laptop has.
      contents: `${JSON.stringify({ components: 'src/components' }, undefined, 2)}\n`,
      path: 'sigil.json',
    },
    { contents: entry(opts), path: `src/index.${e}` },
    { contents: vitestConfig(opts), path: `vitest.config.${e}` },
    { contents: appTest(opts), path: `test/app.test.${e}` },
  ];

  // GitHub reads both only at the repository's root, which a member is not
  if (!opts.member) {
    files.push(
      { contents: releaseWorkflow(opts), path: '.github/workflows/release.yml' },
      { contents: dependabotConfig(), path: '.github/dependabot.yml' }
    );
  }

  // a JSX app has nothing for a dev runner to do: Node cannot load the component
  // it would start, and the `dev` script builds and runs the bundle instead
  if (!builtToRun(opts)) {
    files.push({ contents: devRunner(opts), executable: true, path: `dev.${e}` });
  }

  if (opts.tui !== undefined) {
    const syntax = opts.syntax ?? 'jsx';
    files.push(
      {
        contents: component({
          language: opts.language,
          layout: opts.layout,
          linter: opts.linter,
          manager: opts.manager,
          name: opts.name,
          syntax,
          tui: opts.tui,
        }),
        path: componentPath(opts.language, syntax),
      },
      {
        contents: tuiTest({ language: opts.language, name: opts.name, syntax, tui: opts.tui }),
        path: `test/tui.test.${e}`,
      }
    );

    if (opts.tui.at === 'command') {
      if (opts.layout === 'single') {
        throw new Error('A single-command app has no commands to launch a full-screen app from');
      }
      files.push({
        contents: tuiCommand(opts.language, syntax, opts.name, opts.tui.command),
        path: `src/commands/${opts.tui.command}.${e}`,
      });
    }
  }

  if (opts.language === 'ts') {
    files.splice(1, 0, { contents: tsconfig(opts), path: 'tsconfig.json' });
  }

  if (opts.layout === 'multi') {
    files.push({
      contents: exampleCommand(opts.language).replaceAll('${bin}', opts.name),
      path: `src/commands/hello.${e}`,
    });
  }

  const linter = linterConfig(opts.linter, opts.language, opts.nestedBiome);
  if (linter) {
    files.push(linter);
  }

  return files;
}
