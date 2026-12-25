import { BASH_BOUND, BASH_TEST, bashError, spawnBashSync } from '../../sigil/test/bash.ts';
import { writeExecutable } from '../../sigil/test/executable.ts';
import { assertToolchain, label, outputName, parseTarget } from '../src/build/compile.ts';
import { agentInstructionsSource, SITE_URL } from '../src/scaffold/agents.ts';
import {
  ACTIONS,
  isExactVersion,
  nameProblem,
  PNPM_MAJOR,
  VLT_MAJOR,
  scaffold,
  sorted,
  type ScaffoldOptions,
} from '../src/scaffold/index.js';
import {
  allLines,
  expressionsInRun,
  outsideSteps,
  readWorkflow,
  runBlocks,
  stepsMatching,
  unpinned,
  usesOf,
  withInlineRunExpression,
  withSecretAfterSteps,
} from './workflow.ts';
import { runCommand } from '@ttylabs/sigil/testing';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * `sigil new`.
 *
 * The templates are checked here; whether a scaffolded app actually installs,
 * runs, checks and builds is `demos`-shaped work that needs a network and a
 * package manager, so it is done by hand rather than in the suite -- the one
 * exception is each linter, which `new-linters.test.ts` installs and runs where
 * the network is the point (SIG-1109). What *is*
 * checked is every claim the templates make that can be read without running
 * them -- and the two that bit during development, which were both silent.
 */

const cli = resolve(dirname(fileURLToPath(import.meta.url)), '../src/sigil.ts');

const OPTIONS: ScaffoldOptions = {
  language: 'ts',
  layout: 'multi',
  linter: 'oxlint',
  manager: 'pnpm',
  name: 'demo',
  version: '0.0.1',
  versions: { '@types/node': '26.6.2', typescript: '7.0.2', vitest: '5.0.3' },
};

/** The scaffold as a map, for asking about one file. */
function files(overrides: Partial<ScaffoldOptions> = {}): Map<string, string> {
  return new Map(scaffold({ ...OPTIONS, ...overrides }).map((file) => [file.path, file.contents]));
}

/** One file's parsed JSON. */
function json(path: string, overrides: Partial<ScaffoldOptions> = {}): Record<string, never> {
  return JSON.parse(files(overrides).get(path) as string) as Record<string, never>;
}

describe('an app name', () => {
  it.each([
    ['', 'A name is required'],
    ['.hidden', 'dot or an underscore'],
    ['_private', 'dot or an underscore'],
    ['@acme', '@scope/name'],
    ['@acme/thing/deeper', '@scope/name'],
    ['MyCli', 'lowercase'],
    ['my cli', 'lowercase letters'],
  ])('should refuse %s', (name, because) => {
    expect(nameProblem(name)).toContain(because);
  });

  it.each(['my-cli', 'mycli', 'my.cli', 'my_cli', 'cli2', '@acme/thing'])(
    'should take %s',
    (name) => {
      expect(nameProblem(name)).toBeUndefined();
    }
  );
});

describe('the scaffold', () => {
  it("should sort a manifest's keys by code unit, not by the process locale", () => {
    // the manifest is the first file a new app commits, so its bytes must not
    // depend on the machine that scaffolded it. No key written today is one
    // the two orders disagree about, which is why this asks the sorter rather
    // than the scaffold: no collation puts `B` before `a` or `a-b` before
    // `a_b`, and code-unit order puts both first, so this fails under
    // `localeCompare` on every machine
    const keys = Object.keys(sorted({ a_b: '', a: '', 'a-b': '', B: '' }));
    expect(keys).toEqual(['B', 'a', 'a-b', 'a_b']);
    expect(sorted({ b: '2', a: '1' })).toEqual({ a: '1', b: '2' });
  });

  it('should name every tool its scripts run', () => {
    // the defect this is here for, and it was silent: the linter's version was
    // read off a manifest that did not have it, `JSON.stringify` dropped the
    // undefined, and the app got a `lint` script for a tool nothing installed.
    //
    // Every script rather than the `lint` one, which is what it walked: the
    // `test` script arrived later and named `vitest`, so dropping `vitest` from
    // the devDependencies while leaving the script was the same defect on a
    // second script and this stayed green. The tools that are not packages are
    // an explicit list, so the next one is a decision somebody makes
    const BUILTIN = new Set(['node', 'sigil', 'tsc']);

    for (const linter of ['oxlint', 'eslint', 'biome', 'none'] as const) {
      const manifest = json('package.json', { linter });
      const scripts = manifest.scripts as Record<string, string>;
      const deps = manifest.devDependencies as Record<string, string>;

      for (const [name, script] of Object.entries(scripts)) {
        const tool = script.split(' ')[0] as string;
        if (BUILTIN.has(tool)) {
          continue;
        }
        const named = Object.keys(deps).some((dep) => dep.includes(tool));

        expect(
          named,
          `${linter}: the "${name}" script runs "${tool}" and nothing installs it`
        ).toBe(true);
      }

      for (const [dep, spec] of Object.entries(deps)) {
        expect(spec, `${linter}: ${dep} has no version`).toBeTruthy();
      }
    }
  });

  it('should write no lint script when there is no linter', () => {
    const manifest = json('package.json', { linter: 'none' });
    expect((manifest.scripts as Record<string, string>).lint).toBeUndefined();
    expect(files({ linter: 'none' }).has('.oxlintrc.json')).toBe(false);
  });

  it('should write the linter config the manifest implies', () => {
    expect(files({ linter: 'oxlint' }).has('.oxlintrc.json')).toBe(true);
    expect(files({ linter: 'eslint' }).has('eslint.config.js')).toBe(true);
    expect(files({ linter: 'biome' }).has('biome.json')).toBe(true);
  });

  it('should name the schema of the Biome it installs, so the file and the tool agree', () => {
    // a range installed whatever was newest and the file named 2.0.0, and Biome
    // printed a deprecation notice about the mismatch on every run (SIG-1109)
    const spec = (
      json('package.json', { linter: 'biome' }).devDependencies as Record<string, string>
    )['@biomejs/biome'] as string;
    expect(spec).toMatch(/^\d+\.\d+\.\d+$/);
    expect(json('biome.json', { linter: 'biome' }).$schema).toBe(
      `https://biomejs.dev/schemas/${spec}/schema.json`
    );
  });

  it('should write the formatter settings the scaffold is written in, for `biome check`', () => {
    // `biome check .` runs the formatter, whose defaults are tabs and double quotes
    // where the files written here are two spaces and single quotes
    const config = json('biome.json', { linter: 'biome' }) as Record<string, any>;
    expect(config.formatter).toMatchObject({ indentStyle: 'space', indentWidth: 2 });
    expect(config.javascript.formatter.quoteStyle).toBe('single');
    // `JSON.stringify` writes every array one item to a line, which Biome would
    // collapse where it fits, and `tsconfig.json` is one
    expect(config.json.formatter.expand).toBe('always');
    // vlt's lockfile is compact JSON, which Biome formats where it leaves npm's and
    // pnpm's alone
    expect(config.files.includes).toContain('!vlt-lock.json');
    // the imports are in oxfmt's order, which Biome sorts differently
    expect(config.assist.actions.source.organizeImports).toBe('off');
  });

  it('should lint every file the scaffold writes, with Node as the environment', () => {
    for (const language of ['js', 'ts'] as const) {
      const config = files({ language, linter: 'eslint' }).get('eslint.config.js') as string;
      expect(config, language).toContain('globals.node');
      // matched by extension, since a flat config reads `.js`, `.mjs` and `.cjs`
      // and nothing else on its own
      for (const extension of ['js', 'jsx', 'ts', 'tsx']) {
        expect(config, `${language}: ${extension}`).toMatch(
          new RegExp(`files: \\['\\*\\*/\\*\\.\\{[^}]*\\b${extension}\\b`)
        );
      }
      expect(config.includes("from 'typescript-eslint'"), language).toBe(language === 'ts');
    }
  });

  it('should never write typescript-eslint beside a TypeScript it cannot read', () => {
    // typescript-eslint reads the program through the JavaScript API, which 7.0
    // does not have: npm refuses the pair, and eslint stops with "typescript-eslint
    // does not support TS 7.0" where it was forced. So an eslint TypeScript app
    // carries the last 6.x and every other linter keeps the toolchain's own
    const dev = (linter: 'biome' | 'eslint' | 'oxlint', language: 'js' | 'ts') =>
      json('package.json', { language, linter }).devDependencies as Record<string, string>;

    expect(dev('eslint', 'ts')['typescript-eslint']).toMatch(/^\d+\.\d+\.\d+$/);
    expect(dev('eslint', 'ts').typescript).toMatch(/^6\.\d+\.\d+$/);
    expect(dev('oxlint', 'ts').typescript).toBe(OPTIONS.versions.typescript);
    expect(dev('biome', 'ts').typescript).toBe(OPTIONS.versions.typescript);
    expect(dev('eslint', 'js')['typescript-eslint']).toBeUndefined();
    expect(dev('eslint', 'js').typescript).toBeUndefined();
    expect(dev('eslint', 'js').globals).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('should set lib and types, which an ejected component needs', () => {
    // not boilerplate: lib.dom declares setInterval(): number, which shadows
    // node's NodeJS.Timeout and makes an ejected spinner fail to compile with
    // `Property 'unref' does not exist on type 'number'`
    const options = json('tsconfig.json').compilerOptions as unknown as Record<string, string[]>;
    expect(options.lib).toStrictEqual(['esnext']);
    expect(options.types).toStrictEqual(['node']);
  });

  it('should configure JSX, which is the canonical syntax', () => {
    // the same kind of line as `lib` and `types`, and it was missing: without
    // `jsx` a `.tsx` is TS17004 in the editor, and with `jsx` but no
    // `jsxImportSource` it is TS2875, naming `react/jsx-runtime` -- a package a
    // sigil app does not depend on. `sigil build` hands the bundler the same
    // import source, so what this buys is `tsc` agreeing with the build rather
    // than the build being right on its own
    const options = json('tsconfig.json').compilerOptions as unknown as Record<string, string>;
    expect(options.jsx).toBe('react-jsx');
    expect(options.jsxImportSource).toBe('@ttylabs/sigil');
  });

  it('should write no tsconfig for a JavaScript app', () => {
    expect(files({ language: 'js' }).has('tsconfig.json')).toBe(false);
    expect(files({ language: 'js' }).has('src/index.js')).toBe(true);
    expect(files({ language: 'js' }).has('dev.js')).toBe(true);
  });

  it('should say what a relative path in the schema is relative to', () => {
    // the other silent one: without `baseDir` the build resolves './commands'
    // against the entry and the runtime resolves it against the working
    // directory, so the app builds and then cannot start
    const entry = files().get('src/index.ts') as string;
    expect(entry).toContain('baseDir: import.meta.dirname');
    expect(entry).toContain("commands: './commands'");
  });

  it('should not need a baseDir for a single-command app', () => {
    const entry = files({ layout: 'single' }).get('src/index.ts') as string;
    expect(entry).not.toContain('commands:');
    expect(entry).toContain('run(');
  });

  it('should scaffold a single-command app that produces its output', async () => {
    // The gap that let SIG-150 ship, which is why this is here rather than
    // among the text assertions: the single layout's generated test asserted
    // `--help`, and `--help` worked. What did not was the thing the app is
    // *for* -- `main()` dispatched only the command that matched and the root
    // is never one, so the as-scaffolded app answered `demo world` with no
    // output at all, exit zero.
    //
    // This file's own header says running a scaffolded app needs a network and
    // a package manager, and for the single layout that is too strong: its
    // entry imports nothing, so the one file can be written out and imported.
    // JavaScript deliberately, because a `.ts` under vitest would prove vite can
    // read TypeScript rather than anything about this schema.
    const scratch = mkdtempSync(join(tmpdir(), 'sigil-single-'));

    try {
      const entry = join(scratch, 'single-entry.js');
      writeFileSync(
        entry,
        files({ language: 'js', layout: 'single' }).get('src/index.js') as string
      );

      const { default: schema } = (await import(pathToFileURL(entry).href)) as {
        default: Record<string, unknown>;
      };
      const ran = await runCommand({ argv: ['world'], schema });

      expect(ran.code).toBe(0);
      expect(ran.out).toBe('hello world\n');
      expect(ran.err).toBe('');
    } finally {
      rmSync(scratch, { force: true, recursive: true });
    }
  });

  it('should keep the dev runner out of the entry names discovery looks for', () => {
    // `src/cli` is one of them, so a dev runner called that would be a second
    // entry candidate sitting beside the real one
    const paths = [...files().keys()];
    expect(paths).toContain('dev.ts');
    expect(paths).not.toContain('src/cli.ts');
  });

  it('should write a sigil.json so add does not have to guess', () => {
    // `.json` rather than `.jsonc`, because one reader serves both extensions:
    // a comment in a `sigil.json` is read rather than reported, so the name an
    // app already had costs it nothing. `readSigilConfig()` reads a `.jsonc`
    // too, for an app that prefers to say so in the file name
    expect(json('sigil.json')).toStrictEqual({ components: 'src/components' });
    expect([...files().keys()]).not.toContain('sigil.jsonc');
  });

  it('should say where a crash is shown instead of writing a crashes line into sigil.json', () => {
    // SIG-824: JSON cannot carry a comment, so a line holding the default reads
    // as a choice the author made. The README and the agent instructions say it
    // in a sentence each, and the file stays the one line it was
    expect(json('sigil.json')).not.toHaveProperty('crashes');
    for (const path of ['README.md', 'AGENTS.md']) {
      expect(files().get(path) as string, path).toContain('"crashes": "stack"');
    }
  });

  it('should say that npm removes the peer range, in the README and the agent instructions', () => {
    // SIG-1113: an ordinary `npm install @ttylabs/sigil@<x>` deletes it, and `sigil check` then
    // warns about a key the scaffold wrote -- so the two files an author reads say why
    for (const path of ['README.md', 'AGENTS.md']) {
      const text = files().get(path) as string;

      expect(text, path).toContain('npm install @ttylabs/sigil@<version>');
      expect(text, path).toContain('Removing peerDependencies.@ttylabs/sigil in favor of');
      expect(text, path).toContain('"peerDependencies": { "@ttylabs/sigil": "^<version>" }');
    }
  });

  it('should write the agent instructions the website tells everyone else to paste', () => {
    // one block for both readers, so an app `new` made and an app somebody
    // pasted the block into are told the same thing -- including where the
    // skills are, which is the line that makes them findable at all
    const agents = files().get('AGENTS.md') as string;
    const block = agentInstructionsSource().replace('{{version}}', OPTIONS.version);

    expect(agents.startsWith('# demo\n\n## sigil\n')).toBe(true);
    expect(agents).toContain(`sigil v${OPTIONS.version} (`);
    expect(agents).toContain('node_modules/@ttylabs/sigil/skills/sigil/SKILL.md');
    expect(agents).toContain('node_modules/@ttylabs/cli/skills/sigil-cli/SKILL.md');
    expect(agents).not.toMatch(/\{\{|\}\}/);
    expect(agents.endsWith(block.replace('{{site}}', SITE_URL))).toBe(true);
  });

  it("should point Claude Code's instructions at the agent instructions", () => {
    // Claude Code reads `CLAUDE.md`, not `AGENTS.md`; one import keeps them one file
    expect(files().get('CLAUDE.md')).toBe('@AGENTS.md\n');
  });

  it('should write a test that runs the app through the real main()', () => {
    const test = files().get('test/app.test.ts') as string;

    // `runCommand()` rather than `parse()` and the command's own `run()`: a
    // reimplementation is a second answer to what a parse means, and the
    // scaffold is where an author learns which one to reach for
    expect(test).toContain("from '@ttylabs/sigil/testing'");
    expect(test).toContain('runCommand(');
    // relative to `test/`, which is where it lands -- the dev runner is at the
    // root and its specifier is a different one
    expect(test).toContain("from '../src/index.ts'");
  });

  it('should tell the reader that a test runner has no terminal', () => {
    // the whole reason the subpath exists, and the one thing a test like the
    // one above cannot demonstrate: a worker's streams are pipes, so every
    // render comes out at the fallback width with no colour -- the one case
    // that cannot fail. An author who is never told will not derive it
    const test = files().get('test/app.test.ts') as string;

    expect(test).toContain('runOnTerminal()');
    expect(test).toMatch(/pipes/);
  });

  it('should turn the console intercept off, which the capture depends on', () => {
    // measured rather than assumed: with vitest's default, a command that
    // writes with `console.log` has its output taken by the reporter and
    // `ran.out` comes back empty for a command that works perfectly
    const config = files().get('vitest.config.ts') as string;

    expect(config).toContain('disableConsoleIntercept: true');
  });

  it('should name the test file in the paths it type-checks', () => {
    // `sigil build` type-checks with the app's own tsconfig, so a test left out
    // of `include` is one the editor checks and the build does not
    expect(json('tsconfig.json').include).toEqual(['src', 'test', 'dev.ts', 'vitest.config.ts']);
  });

  it("should write the test and its config in the app's own language", () => {
    const paths = [...files({ language: 'js' }).keys()];

    expect(paths).toContain('test/app.test.js');
    expect(paths).toContain('vitest.config.js');
    expect(paths).not.toContain('test/app.test.ts');
  });
});

/**
 * What a case that spawns the CLI is given, where vitest's default is 10 s.
 *
 * Every case in the two `describe`s that run `sigil new` ("the command, end to
 * end" and "the pnpm sigil new reads off the machine") starts a node process on
 * the CLI's source and scaffolds into a temporary directory, which is 0.7 s on
 * an idle runner and took 11.7 s on a Windows one under load (SIG-1085) -- the
 * same test 710 ms and 1,521 ms on the other two Windows jobs of that run. What
 * they answer is what the scaffold wrote, which a slow runner does not change.
 * It bounds how slow a case may be
 * and nothing more: `spawnSync()` blocks the worker, so vitest cannot fire the
 * timer until the child has exited and a hung child still hangs the file. It is
 * the 60 s the other files that spawn this package's CLI give a case
 * (`build-command.test.ts`, `extension-build.test.ts`,
 * `package-command.test.ts`), set on each `describe` as
 * `repl-history.test.ts` does rather than on the cases one by one, where the
 * next one added would be the one that was missed. A `describe` option does
 * not reach `beforeEach` and `afterEach`, which keep `hookTimeout`.
 */
const SPAWNED_CASE = 60_000;

describe('the command, end to end', { timeout: SPAWNED_CASE }, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sigil-new-'));
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  /** Spawned through `process.execPath`, since a shebang starts nothing on Windows. */
  function run(...argv: string[]) {
    return spawnSync(process.execPath, [cli, ...argv], { cwd: dir, encoding: 'utf-8' });
  }

  it('should create an app', () => {
    const result = run('new', 'demo', '--yes', '--no-install', '--no-git');
    expect(result.status).toBe(0);
    expect(existsSync(join(dir, 'demo', 'package.json'))).toBe(true);
    expect(existsSync(join(dir, 'demo', 'src', 'index.ts'))).toBe(true);
    expect(existsSync(join(dir, 'demo', 'src', 'commands', 'hello.ts'))).toBe(true);
  });

  it('should name its argument for what it is', () => {
    // it is the project's name *and* its directory, and calling it `name`
    // read as though a path would do -- which it will not, because the name
    // is validated as an npm package name
    expect(run('new', '--help').stdout).toContain('[project-name]');
  });

  it('should create it somewhere else when told to', () => {
    const result = run('new', 'demo', '--cwd', 'apps', '--yes', '--no-install', '--no-git');
    expect(result.status).toBe(0);
    expect(existsSync(join(dir, 'apps', 'demo', 'package.json'))).toBe(true);
  });

  // `&` splits a line as a space does, and `cd` reads a leading `-` as an option
  it.each(['My Projects & Co', './-x'])(
    'should print a cd a shell follows for a standalone project under %s',
    { timeout: BASH_TEST },
    (cwd) => {
      // SIG-1476: only a workspace's `cd` was quoted. A shell is asked, rather
      // than the quoting spelled here
      const result = run('new', 'demo', '--cwd', cwd, '--yes', '--no-install', '--no-git');
      expect(result.status, result.stderr).toBe(0);

      const cd = result.stdout.split('\n').find((line) => line.startsWith('  cd '));
      const args = ['-c', `${cd} && test -f package.json`];
      const shell = spawnBashSync('bash', args, { cwd: dir, timeout: BASH_BOUND });
      if (shell.status !== 0) {
        throw bashError('bash', args, shell);
      }
    }
  );

  it('should say where it put it, and give a cd that works', () => {
    // the file listing used to be the only thing naming the destination, and
    // `cd <name>` was wrong the moment --cwd sent the project somewhere else
    const result = run('new', 'demo', '--cwd', 'apps', '--yes', '--no-install', '--no-git');

    // both paths are printed through `displayPath`, so they are forward-slashed
    // on every platform -- `join` here would be backslashed on Windows
    expect(result.stdout).toContain(join(dir, 'apps', 'demo').replaceAll('\\', '/'));
    expect(result.stdout).toContain('cd apps/demo');
  });

  /**
   * A directory holding a fake executable per name, and nothing else.
   *
   * The whole question is which package managers are on `PATH`, so the test
   * has to own `PATH` -- asking the machine would make the answer depend on
   * what happens to be installed on it, which is different on every developer's
   * laptop and on each of CI's nine combinations.
   */
  function withManagers(...names: string[]): string {
    const bin = join(dir, 'bin');
    // emptied first, or a second call in one case inherits the first's
    // executables and is answering a question nobody asked
    rmSync(bin, { force: true, recursive: true });
    mkdirSync(bin, { recursive: true });
    for (const name of names) {
      // a `.cmd` on Windows, where an extensionless file is not a program
      // and `which` is right to say so
      const file = join(bin, `${name}${process.platform === 'win32' ? '.cmd' : ''}`);
      writeExecutable(file, '#!/bin/sh\nexit 0\n');
    }
    return bin;
  }

  /**
   * The environment, with `PATH` replaced rather than joined by a second key.
   *
   * Windows env names are case-insensitive and `process.env` there holds
   * `Path`, so spreading it and adding `PATH` hands the child both -- and which
   * one wins is nothing to rely on.
   */
  function envWithPath(path: string): NodeJS.ProcessEnv {
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path') {
        delete env[key];
      }
    }
    return { ...env, PATH: path };
  }

  /** Scaffolds with only `names` installed, and answers which manager it chose. */
  function managerFor(...names: string[]): string | undefined {
    const result = spawnSync(
      process.execPath,
      [cli, 'new', 'demo', '--yes', '--no-install', '--no-git'],
      { cwd: dir, encoding: 'utf-8', env: envWithPath(withManagers(...names)) }
    );
    return /^\s*(\S+) run dev/m.exec(result.stdout)?.[1];
  }

  it('should use the only package manager that is installed', () => {
    expect(managerFor('npm')).toBe('npm');
    rmSync(join(dir, 'demo'), { force: true, recursive: true });
    expect(managerFor('vlt')).toBe('vlt');
    rmSync(join(dir, 'demo'), { force: true, recursive: true });
    expect(managerFor('pnpm')).toBe('pnpm');
  });

  it('should prefer pnpm when there is a choice', () => {
    expect(managerFor('pnpm', 'vlt', 'npm')).toBe('pnpm');
  });

  it('should fall back to npm when pnpm is not one of them', () => {
    expect(managerFor('vlt', 'npm')).toBe('npm');
  });

  it('should say npm when it can find none of them', () => {
    // npm ships with node, so an empty answer is a PATH this cannot see
    // rather than a machine with no package manager on it
    expect(managerFor()).toBe('npm');
  });

  it('should take --pm over what is installed', () => {
    const result = spawnSync(
      process.execPath,
      [cli, 'new', 'demo', '--pm', 'vlt', '--yes', '--no-install', '--no-git'],
      { cwd: dir, encoding: 'utf-8', env: envWithPath(withManagers('pnpm', 'npm')) }
    );
    expect(result.stdout).toContain('vlt run dev');
  });

  it('should refuse a --pm it does not know', () => {
    const result = run('new', 'demo', '--pm', 'yarn', '--yes', '--no-install', '--no-git');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('yarn');
  });

  it('should take an absolute --cwd', () => {
    const target = join(dir, 'absolute');
    run('new', 'demo', '--cwd', target, '--yes', '--no-install', '--no-git');
    expect(existsSync(join(target, 'demo', 'package.json'))).toBe(true);
  });

  it('should make a --cwd that is not there yet', () => {
    // the scaffold makes each file's directory as it goes, so naming somewhere
    // new is `mkdir -p` rather than an error
    run('new', 'demo', '--cwd', 'a/b/c', '--yes', '--no-install', '--no-git');
    expect(existsSync(join(dir, 'a', 'b', 'c', 'demo', 'package.json'))).toBe(true);
  });

  it('should expand a ~ the shell did not eat', () => {
    // `--cwd "~/projects"` is quoted, so the tilde reaches the process -- and
    // `resolve()` alone would make a directory *called* `~`, which is the
    // failure paths.ts already records.
    //
    // Home is pointed at the temp directory so this never writes to a real
    // one, and it takes *both* variables: `expand()` goes through
    // `os.homedir()`, which reads `HOME` on POSIX and `USERPROFILE` on
    // Windows. Setting only the first passes everywhere it was written and
    // scaffolds into the actual profile directory on the one platform it was
    // not.
    const home = join(dir, 'fake-home');
    const result = spawnSync(
      process.execPath,
      [cli, 'new', 'demo', '--cwd', '~/projects', '--yes', '--no-install', '--no-git'],
      {
        cwd: dir,
        encoding: 'utf-8',
        env: { ...process.env, HOME: home, USERPROFILE: home },
      }
    );

    expect(result.status).toBe(0);
    expect(existsSync(join(home, 'projects', 'demo', 'package.json'))).toBe(true);
    expect(existsSync(join(dir, '~'))).toBe(false);
  });

  it('should still refuse a path as the name', () => {
    // saying where and saying what it is called are two questions, and this is
    // the half that stays a package name
    const result = run('new', 'sub/dir/app', '--yes', '--no-install', '--no-git');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('lowercase letters');
  });

  it('should refuse a directory with something already in it', () => {
    run('new', 'demo', '--yes', '--no-install', '--no-git');
    const again = run('new', 'demo', '--yes', '--no-install', '--no-git');
    expect(again.status).not.toBe(0);
    expect(again.stderr).toContain('not empty');
  });

  it('should refuse a name it cannot use', () => {
    const result = run('new', 'My-CLI', '--yes', '--no-install', '--no-git');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('lowercase');
  });

  it('should depend on published versions', () => {
    // there was a `--link` that pointed a scaffolded app at a checkout, for
    // as long as these packages were unpublished. A local path in a
    // dependency keeps working right up until somebody commits it, so the
    // flag went with the publish rather than staying as an escape hatch
    run('new', 'demo', '--yes', '--no-install', '--no-git');
    const manifest = JSON.parse(readFileSync(join(dir, 'demo', 'package.json'), 'utf-8')) as Record<
      string,
      Record<string, string>
    >;

    for (const spec of [
      manifest.dependencies?.['@ttylabs/sigil'],
      manifest.devDependencies?.['@ttylabs/cli'],
    ]) {
      expect(spec).toBeDefined();
      expect(spec).not.toMatch(/^(file|link):/);
    }
  });
});

/**
 * The release workflow, which is the half of packaging a scaffold can supply.
 *
 * The drift guard is the one worth having. The workflow spells five targets and
 * five binary names as literal text, so nothing in a build connects it to
 * `parseTarget()` or `binaryName()` -- and a scaffolded CI that fails on an
 * app's first tag is the worst possible place to find that out. These assert
 * the literals against the functions that have to accept them.
 */
describe('the release workflow', () => {
  /** The workflow, as the scaffold writes it. */
  function workflow(overrides: Partial<ScaffoldOptions> = {}): string {
    return files(overrides).get('.github/workflows/release.yml') as string;
  }

  it('should be written, because a release is every target at once', () => {
    expect(workflow()).toBeDefined();
  });

  it('should name only targets sigil package accepts', () => {
    // every `--target` in the file, read back out rather than listed again here
    const named = [...workflow().matchAll(/--target (\S+)/g)].map((m) => m[1] as string);

    expect(named.length).toBeGreaterThan(0);

    for (const text of named) {
      // the assertion: a target the workflow names has to be one the command
      // reads, and `parseTarget()` throws on anything else
      expect(label(parseTarget(text))).toBe(text);
    }
  });

  it('should attach a file for each target, named the way package names it', () => {
    const file = workflow();
    const named = [...file.matchAll(/--target (\S+)/g)].map((m) => m[1] as string);

    const all = named.map((text) => parseTarget(text));

    for (const target of all) {
      // through `outputName()` rather than spelled here, so this asserts the
      // workflow's literals against the convention `sigil package` actually
      // follows -- the target suffix a release gets, and the `.exe` that is
      // easy to get wrong and impossible to notice from a Mac
      expect(file).toContain(`release/${outputName('demo', target, all)}`);
    }

    // and nothing it does not build, which is what catches a target removed
    // from the package step and left in the release step
    const attached = [...file.matchAll(/release\/demo-(\S+)/g)].map((m) =>
      (m[1] as string).replace(/\.exe$/, '')
    );
    expect([...attached].sort()).toEqual([...named].sort());
  });

  it('should run where a darwin binary can be signed, which is a Mac', () => {
    // The workflow ran on `ubuntu-latest` and packaged two darwin targets, so
    // every app `sigil new` made failed its release at the Package step on its
    // first tag: `sigil package` signs every darwin binary it writes, and
    // `codesign` ships only with macOS. Nothing in CI runs a generated
    // workflow, so the suite could not see it -- which is what this is for.
    //
    // The runner was the fix rather than skipping the signature on a non-Mac
    // host, because `signsOn()` records the measurement that rules the second
    // one out: Bun's darwin output reports `adhoc, linker-signed` and is
    // SIGKILLed anyway, so a Linux cross-build would attach a binary nobody can
    // run -- a broken release in place of a failed build.
    const file = workflow();
    const named = [...file.matchAll(/--target (\S+)/g)].map((m) => parseTarget(m[1] as string));
    const nowhere = mkdtempSync(join(tmpdir(), 'sigil-nocodesign-'));
    const path = process.env.PATH;

    // whether these targets need `codesign` is asked of the command's own
    // pre-flight over a `PATH` that has none, rather than by looking for
    // `darwin` in the text: which targets get signed is `signsOn()`'s rule, and
    // spelling it here would be a second copy free to agree while the real one
    // moves
    let refused: Error | undefined;
    try {
      process.env.PATH = nowhere;
      assertToolchain('bun', named, undefined);
    } catch (e) {
      refused = e as Error;
    } finally {
      process.env.PATH = path;
      rmSync(nowhere, { force: true, recursive: true });
    }

    // asserted rather than used as a condition: a workflow that stopped naming
    // a darwin target would make the implication below vacuously true, and this
    // is the line that fails instead
    expect(refused?.message).toMatch(/codesign is not installed/);
    expect(file).toContain('runs-on: macos-latest');
    expect(file).not.toContain('ubuntu');
  });

  it('should run every target in one job, which is what bun buys', () => {
    // a matrix would be the Node shape, and the comment says so -- this is the
    // assertion that the scaffolded workflow is the single-job one
    expect(workflow()).not.toContain('strategy:');
    expect(workflow()).toContain('oven-sh/setup-bun');
  });

  it.each([
    ['pnpm', 'pnpm install --frozen-lockfile', 'pnpm exec sigil package', 'pnpm run test'],
    ['npm', 'npm ci', 'npx sigil package', 'npm run test'],
    // `vlt` is the ternary's fallthrough branch and was the one manager this
    // test did not read -- which is also the one whose spellings nobody had
    // verified when the workflow was written, so misspelling `vlt exec` as
    // `vlt x` would have passed the suite. Checked against a real vlt 1.1.1:
    // `install --frozen-lockfile`, `exec <executable>` and `run <script>` are
    // all real.
    ['vlt', 'vlt install --frozen-lockfile', 'vlt exec sigil package', 'vlt run test'],
  ] as const)(
    'should spell its commands with %s, the manager the app was set up with',
    (manager, install, exec, test) => {
      // a scaffolded CI that installs with a manager the app was not set up
      // with fails on the first tag, which is the one run nobody gets to redo
      const file = workflow({ manager });

      expect(file).toContain(install);
      expect(file).toContain(exec);
      expect(file).toContain(test);
    }
  );

  it.each([
    ['vlt', `npm install --global --ignore-scripts vlt@${VLT_MAJOR}`],
    ['pnpm', `npm install --global --allow-scripts=pnpm pnpm@${PNPM_MAJOR}`],
  ] as const)('should install %s, which the runner does not have', (manager, step) => {
    // npm ships with Node and is the only one of the three a runner has. The
    // macOS images list npm and Yarn under Package Management and neither pnpm
    // nor corepack, so the workflow ran `vlt install` and `pnpm install` where
    // nothing had installed them -- the release failed at its first step on
    // the first tag, and for pnpm that is the default path
    const file = workflow({ manager });

    expect(file).toContain(step);
    // before anything runs it, which a step appended at the end would not be
    expect(file.indexOf(step)).toBeLessThan(file.indexOf(`run: ${manager} `));
  });

  it('should install nothing for npm, which ships with Node', () => {
    expect(workflow({ manager: 'npm' })).not.toContain('--global');
  });

  it.each(['npm', 'pnpm', 'vlt'] as const)(
    'should leave one blank line between steps for %s',
    (manager) => {
      // the step slot was spliced in between two blank lines, so a manager
      // with no step left a double gap where the install would have been
      expect(workflow({ manager })).not.toMatch(/\n[ ]*\n[ ]*\n/);
    }
  );

  it('should install a pnpm this repository uses', () => {
    // the pin is a major measured against the lockfiles pnpm writes, and the
    // pnpm that measurement trusts is the one this repository is built with --
    // so moving the repository to a new major has to move the scaffold's too,
    // or say why not
    const root = JSON.parse(readFileSync(join(cli, '../../../../package.json'), 'utf-8')) as {
      packageManager: string;
    };

    expect(root.packageManager).toMatch(/^pnpm@/);
    expect(root.packageManager.split('@')[1]?.split('.')[0]).toBe(String(PNPM_MAJOR));
  });

  /** The release workflow as the shared reader sees it. */
  const read = (overrides: Partial<ScaffoldOptions> = {}) => readWorkflow(workflow(overrides));

  /** The workflow's one job's steps. */
  const stepsOf = (overrides: Partial<ScaffoldOptions> = {}) =>
    read(overrides).jobs.get('release')?.steps ?? [];

  /** Uncommented lines only: a comment saying `persist-credentials` is not the setting. */
  const code = (text: string) => allLines(readWorkflow(text));

  describe('what runs with the repository token (SIG-418)', () => {
    it.each(['npm', 'pnpm', 'vlt'] as const)(
      'should pin every action to a commit SHA and name its release, for %s',
      (manager) => {
        // the same rule `the workflows` in cli.test.ts holds this repository's
        // own to, from the same function (`unpinned()`): a tag can be moved, and
        // this job runs the app's devDependencies beside a token that can write
        // to the repository
        const uses = usesOf(code(workflow({ manager })));

        expect(uses.length).toBe(3);
        expect(uses.filter((use) => unpinned(use) !== undefined)).toStrictEqual([]);
        // and they are the table's, so the comment and the SHA cannot part
        expect(uses.sort()).toStrictEqual(
          Object.values(ACTIONS)
            .map((action) => `${action.repo}@${action.sha} # ${action.version}`)
            .sort()
        );
      }
    );

    it.each([
      ['npm', 'npm ci --ignore-scripts'],
      ['pnpm', 'pnpm install --frozen-lockfile --ignore-scripts'],
    ] as const)('should install with %s without running a dependency script', (manager, cmd) => {
      expect(code(workflow({ manager }))).toContain(`        run: ${cmd}`);
    });

    it('should install with vlt, which runs no dependency script and has no flag to say so', () => {
      // `vlt install --help` has `--allow-scripts` and nothing that skips them:
      // an install leaves lifecycle scripts unrun until `vlt build`
      const lines = code(workflow({ manager: 'vlt' }));
      expect(lines).toContain('        run: vlt install --frozen-lockfile');
      expect(lines.join('\n')).not.toContain('vlt build');
    });

    it('should leave no credentials in the checkout', () => {
      for (const manager of ['npm', 'pnpm', 'vlt'] as const) {
        const checkout = stepsOf({ manager }).find((step) => step.name === 'Checkout repository');
        expect(checkout?.lines).toContain('          persist-credentials: false');
      }
    });

    it('should hand the token to the release step alone', () => {
      const token = /secrets\.|github\.token|GH_TOKEN/;
      for (const manager of ['npm', 'pnpm', 'vlt'] as const) {
        expect(stepsMatching(read({ manager }), /secrets\.|github\.token/)).toStrictEqual([
          'Create the release',
        ]);
        // nor at the job or the workflow, where every step would have it: not
        // before the steps, and not after them either
        expect(outsideSteps(read({ manager }), token)).toStrictEqual([]);
      }
    });

    it('should refuse a token a job holds after its steps', () => {
      // the shape the last step used to absorb: a key that follows the steps
      // list is the job's, and gives every step the secret
      const token = /secrets\.|github\.token|GH_TOKEN/;
      for (const manager of ['npm', 'pnpm', 'vlt'] as const) {
        const text = workflow({ manager });
        const sabotaged = readWorkflow(withSecretAfterSteps(text));
        const [found, ...rest] = outsideSteps(sabotaged, token);
        expect(found, manager).toContain('after its steps');
        expect(rest, manager).toStrictEqual([]);
        // and it is not one of the release step's own lines
        expect(stepsMatching(sabotaged, /secrets\./), manager).toStrictEqual([]);
      }
    });

    it('should put no expression inside a run block', () => {
      // an expression is pasted into the script before the shell parses it
      for (const manager of ['npm', 'pnpm', 'vlt'] as const) {
        expect(runBlocks(code(workflow({ manager }))).length, manager).toBeGreaterThan(3);
        expect(expressionsInRun(read({ manager })), manager).toStrictEqual([]);
      }
    });

    it('should refuse an inline `- run:` step holding an expression', () => {
      // a step that opens with `run:` has no `name:`, so nothing keyed by name
      // finds it: the check has to be asked of every step
      for (const manager of ['npm', 'pnpm', 'vlt'] as const) {
        const found = expressionsInRun(
          readWorkflow(withInlineRunExpression(workflow({ manager })))
        );
        expect(found, manager).toHaveLength(1);
        expect(found[0], manager).toContain('- run: echo');
      }
    });
  });

  describe('which pnpm or vlt the workflow installs (SIG-418, SIG-1412)', () => {
    it('should install the exact pnpm it was given, and say so in package.json', () => {
      const given = { managerVersion: '9.15.4' };
      expect(files(given).get('.github/workflows/release.yml')).toContain(
        'npm install --global --allow-scripts=pnpm pnpm@9.15.4\n'
      );
      expect(json('package.json', given)).toHaveProperty('packageManager', 'pnpm@9.15.4');
    });

    it('should fall back to the major, and write no packageManager, when it was not given one', () => {
      expect(json('package.json')).not.toHaveProperty('packageManager');
      expect(workflow()).toContain(`pnpm@${PNPM_MAJOR}\n`);
    });

    it('should ignore it for npm', () => {
      const given = { manager: 'npm' as const, managerVersion: '9.15.4' };
      expect(json('package.json', given)).not.toHaveProperty('packageManager');
      expect(files(given).get('.github/workflows/release.yml')).not.toContain('9.15.4');
      expect(files(given).get('.github/workflows/release.yml')).not.toContain('--global');
    });

    it('should install the exact vlt it was given, and write no packageManager (SIG-1412)', () => {
      const given = { manager: 'vlt' as const, managerVersion: '1.8.2' };
      expect(files(given).get('.github/workflows/release.yml')).toContain(
        'npm install --global --ignore-scripts vlt@1.8.2\n'
      );
      expect(json('package.json', given)).not.toHaveProperty('packageManager');
    });

    it('should not install whatever vlt is newest when it was given none (SIG-1412)', () => {
      expect(workflow({ manager: 'vlt' })).toContain(`vlt@${VLT_MAJOR}\n`);
    });

    it.each(['12', '^12.1.0', 'latest', '12.1', 'pnpm@12.1.0', '12.1.0+sha512.abc', ''])(
      'should refuse %j, which is not one exact version',
      (managerVersion) => {
        expect(isExactVersion(managerVersion)).toBe(false);
        for (const manager of ['pnpm', 'vlt'] as const) {
          expect(() => scaffold({ ...OPTIONS, manager, managerVersion })).toThrow(
            new RegExp(`exact ${manager} version`)
          );
        }
      }
    );

    it.each(['12.21.0', '9.0.0', '12.0.0-rc.1'])('should take %s', (version) => {
      expect(isExactVersion(version)).toBe(true);
    });
  });

  describe(
    'the pnpm and vlt `sigil new` reads off the machine (SIG-418, SIG-1412)',
    { timeout: SPAWNED_CASE },
    () => {
      let dir: string;

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'sigil-new-pnpm-'));
      });

      afterEach(() => {
        rmSync(dir, { force: true, recursive: true });
      });

      /**
       * Scaffolds an app with a `pnpm`, or `vlt`, on `PATH` that prints `output`.
       *
       * The directory the command is run from holds a `package.json`, and the
       * stand-in answers `1.0.0` -- the pinned pnpm of a project -- wherever it
       * finds one in its working directory. Real pnpm does the same with a
       * `packageManager` field (11.9.0 outside and 12.21.0 inside this repository
       * on the machine that found it), so a `pnpm --version` run from the wrong
       * directory is a test failure rather than a quiet wrong answer.
       */
      function scaffoldedWith(
        output: string,
        status = 0,
        manager: 'pnpm' | 'vlt' = 'pnpm',
        extra: Record<string, string | undefined> = {}
      ): Record<string, string> {
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        const win = process.platform === 'win32';
        writeFileSync(join(dir, 'package.json'), '{}\n');
        writeExecutable(
          join(bin, win ? `${manager}.cmd` : manager),
          win
            ? `@if exist package.json (echo 1.0.0) else (echo ${output})\r\n@exit /b ${status}\r\n`
            : `#!/bin/sh\nif [ -f package.json ]; then echo 1.0.0; else echo '${output}'; fi\nexit ${status}\n`
        );
        const env = { ...process.env };
        for (const key of Object.keys(env)) {
          if (key.toLowerCase() === 'path') delete env[key];
        }
        spawnSync(
          process.execPath,
          [cli, 'new', 'demo', '--pm', manager, '--yes', '--no-install', '--no-git'],
          { cwd: dir, encoding: 'utf-8', env: { ...env, ...extra, PATH: bin } }
        );
        return JSON.parse(readFileSync(join(dir, 'demo', 'package.json'), 'utf-8')) as Record<
          string,
          string
        >;
      }

      it('should write what pnpm --version printed', () => {
        expect(scaffoldedWith('9.15.4').packageManager).toBe('pnpm@9.15.4');
        expect(
          readFileSync(join(dir, 'demo', '.github', 'workflows', 'release.yml'), 'utf-8')
        ).toContain('pnpm@9.15.4\n');
      });

      it('should write nothing when pnpm answers with something that is not a version', () => {
        expect(scaffoldedWith('Corepack is not enabled').packageManager).toBeUndefined();
      });

      it('should write nothing when pnpm fails', () => {
        expect(scaffoldedWith('9.15.4', 1).packageManager).toBeUndefined();
      });

      // Windows looks in the working directory first, which is the new app or the temp
      // directory; the variable is what turns that off, and only its shell reads it
      it('should start every program with the working directory not searched (SIG-1425)', () => {
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        const win = process.platform === 'win32';
        const log = join(dir, 'log');
        for (const name of ['git', 'pnpm']) {
          writeExecutable(
            join(bin, win ? `${name}.cmd` : name),
            win
              ? `@>>"${log}" echo ${name} %NoDefaultCurrentDirectoryInExePath%\r\n`
              : `#!/bin/sh\necho "${name} $NoDefaultCurrentDirectoryInExePath" >> '${log}'\n`
          );
        }
        const env = { ...process.env };
        for (const key of Object.keys(env)) {
          if (['path', 'nodefaultcurrentdirectoryinexepath'].includes(key.toLowerCase())) {
            delete env[key];
          }
        }
        spawnSync(process.execPath, [cli, 'new', 'demo', '--pm', 'pnpm', '--yes'], {
          cwd: dir,
          encoding: 'utf-8',
          env: { ...env, PATH: bin },
        });

        const lines = readFileSync(log, 'utf-8').trim().split(/\r?\n/);
        // the version, `git init` and the install
        expect(lines.map((line) => line.trim())).toStrictEqual(['pnpm 1', 'git 1', 'pnpm 1']);
      });

      it.runIf(process.platform === 'win32')(
        'should not ask a pnpm.cmd in the temp directory for its version (SIG-1425)',
        () => {
          const temp = join(dir, 'temp');
          mkdirSync(temp);
          writeFileSync(join(temp, 'pnpm.cmd'), '@echo 6.6.6\r\n');

          expect(
            scaffoldedWith('9.15.4', 0, 'pnpm', { TEMP: temp, TMP: temp }).packageManager
          ).toBe('pnpm@9.15.4');
        }
      );

      // `shell: true` with no `ComSpec` is a bare `cmd.exe`, looked for where the app is
      it.runIf(process.platform === 'win32')(
        'should start the Windows shell by its path when ComSpec is unset (SIG-1425)',
        () => {
          const unset = { COMSPEC: undefined, ComSpec: undefined };

          expect(scaffoldedWith('9.15.4', 0, 'pnpm', unset).packageManager).toBe('pnpm@9.15.4');
        }
      );

      const release = () =>
        readFileSync(join(dir, 'demo', '.github', 'workflows', 'release.yml'), 'utf-8');

      it('should install the vlt that vlt --version printed (SIG-1412)', () => {
        expect(scaffoldedWith('1.8.2', 0, 'vlt').packageManager).toBeUndefined();
        expect(release()).toContain('--ignore-scripts vlt@1.8.2\n');
      });

      it('should install vlt by major when vlt fails (SIG-1412)', () => {
        scaffoldedWith('1.8.2', 1, 'vlt');
        expect(release()).toContain(`--ignore-scripts vlt@${VLT_MAJOR}\n`);
      });
    }
  );

  describe('the Dependabot config (SIG-418)', () => {
    it('should be written, and keep the workflow pins moving', () => {
      const text = files().get('.github/dependabot.yml') as string;

      expect(text).toContain("package-ecosystem: 'github-actions'");
      expect(text).toContain("directory: '/'");
      expect(text).toMatch(/interval: 'weekly'/);
      // only the actions: the app's own dependencies are the author's policy
      expect(text).not.toContain("'npm'");
    });

    it.each(['npm', 'pnpm', 'vlt'] as const)('should be written for %s', (manager) => {
      expect(files({ manager }).has('.github/dependabot.yml')).toBe(true);
    });
  });

  it('should name the runtime itself, and leave sigil.json out of it', () => {
    // This asserted the opposite and the opposite was a bug: the scaffold
    // pinned `"runtime": "bun"` in `sigil.json`, so `sigil package` arrived with
    // the question already answered, the picker never fired, and an author with
    // no Bun got `bun is not installed` for an app they had never been asked
    // about.
    //
    // CI cannot be asked, so the workflow names it on its own command line --
    // which is also where it belongs, since that file installs Bun itself and
    // so is right whatever the author's machine has.
    const config = JSON.parse(files().get('sigil.json') as string) as {
      package?: { runtime?: string };
    };

    expect(config.package).toBeUndefined();
    expect(workflow()).toContain('--runtime bun');
  });
});
