import { spawnBashSync } from '../../sigil/test/bash.ts';
import { readSigilConfig } from '../src/config.js';
import { run, schema, version } from '../src/index.js';
import { packList } from './pack-list.ts';
import {
  allLines,
  expressionsInRun,
  outsideSteps,
  readWorkflow,
  runBlocks,
  unpinned,
  usesOf,
  withInlineRunExpression,
  withSecretAfterSteps,
} from './workflow.ts';
import { readRoutes } from '@ttylabs/sigil/internal/routes';
import { escapeRegExp } from '@ttylabs/sigil/reference';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'));

/**
 * Captures whatever is written to the real stdout. `run()` writes through the
 * framework, so there is no stream to inject.
 */
function captureStdout() {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((
    chunk: string | Uint8Array
  ) => {
    chunks.push(chunk.toString());
    return true;
  }) as typeof process.stdout.write);

  return {
    restore: () => spy.mockRestore(),
    get text() {
      return chunks.join('');
    },
  };
}

/** Tab, newline and carriage return: a file's own formatting, not a sequence. */
const FORMATTING = new Set([0x09, 0x0a, 0x0d]);

/**
 * Every code point in `text` that a terminal would act on rather than print,
 * with how often each occurs.
 *
 * C0 and `DEL`, then C1 -- where U+009B is a CSI all by itself, and is one of
 * the two escapes `packages/sigil/src/ansi/codes.ts` builds. This used to live in
 * `packages/sigil/test/dist.test.ts` and read that package's `dist/` alone; it
 * moved here, where the suite already needs every package built, so that one
 * definition covers all five.
 */
function controlCharacters(text: string): Map<number, number> {
  const found = new Map<number, number>();
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (!FORMATTING.has(code) && (code < 0x20 || (code >= 0x7f && code <= 0x9f))) {
      found.set(code, (found.get(code) ?? 0) + 1);
    }
  }
  return found;
}

describe('@ttylabs/cli', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    // a leaked exit code would fail the entire test run
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  describe('version()', () => {
    it('should report the version from its own manifest', () => {
      expect(version()).toBe(pkg.version);
    });
  });

  describe('schema()', () => {
    it('should name the program after the bin', () => {
      expect(schema().name).toBe('sigil');
      expect(Object.keys(pkg.bin)).toEqual(['sigil']);
    });

    it('should name its version rather than declaring the flag', () => {
      // the framework adds `-v, --version` and answers it, the way it adds
      // `--help` -- which is what keeps the built CLI and the source one the
      // same program, since `sigil build` calls `main()` itself and whatever
      // a bin wrapped around it is not in the bundle
      // it declares no root options at all now: `-v, --version` was the only
      // one, and the framework owns both the flag and the answer
      expect(schema().options).toBeUndefined();
      expect(typeof schema().version).toBe('function');
      expect((schema().version as () => string)()).toBe(pkg.version);
    });

    it('should route its commands off its own filesystem', () => {
      // the toolchain is the acceptance test, so it uses the router it ships
      // rather than a map written out beside it. `baseDir` is what makes the
      // path mean this directory instead of wherever the user was standing
      expect(schema().commands).toBe('./commands');
      expect(schema().baseDir).toBeTypeOf('string');
    });

    it('should route only commands that are the whole of what they claim', () => {
      // a command that exists and refuses is worse than one that does not
      // exist yet, because only the second is honest in --help. All five are
      // complete: `add` copies, `check` reads, `build` bundles and runs
      // `check`'s pass rather than replacing it, `new` scaffolds, and
      // `reference` writes the command reference and the surface snapshot.
      const dir = join(root, 'src', 'commands');
      const names = (readRoutes(dir)?.routes ?? []).map((route) => route.name).sort();

      expect(names).toEqual(['add', 'api', 'build', 'check', 'mcp', 'new', 'package', 'reference']);
    });

    it('should keep the shared pass out of the command list', () => {
      // `_inspect.ts` is one pass for two commands and is not a command; the
      // `_` prefix is what says so, and this is that rule read from inside
      // the repo that wrote it
      const dir = join(root, 'src', 'commands');
      const names = (readRoutes(dir)?.routes ?? []).map((route) => route.name);

      expect(existsSync(join(dir, '_inspect.ts'))).toBe(true);
      expect(names).not.toContain('_inspect');
    });
  });

  describe('--version', () => {
    // it has no use for the command tree, and since the toolchain started
    // routing its own commands it was paying to build one
    it('should answer without reading the command directory', () => {
      const result = spawnSync(process.execPath, [join(root, 'src', 'sigil.ts'), '--version'], {
        cwd: root,
        encoding: 'utf-8',
        env: { ...process.env, DEBUG: 'sigil*' },
      });

      expect(result.stdout.trim()).toBe(version());
      expect(result.stderr).not.toContain('Walking command directory');
    });

    it('should leave every other spelling to the parser', async () => {
      // the fast path is the whole of argv rather than the flag appearing in
      // it, because each of these is a question with a second half that the
      // parser already answers -- and a scan here that reproduced them would
      // be a second parser to keep in agreement
      for (const argv of [
        ['--help', '--version'],
        ['--version', '--help'],
        ['help', '--version'],
      ]) {
        const out = captureStdout();
        try {
          await run(argv);
        } finally {
          out.restore();
        }
        expect(out.text, argv.join(' ')).toContain('Usage: sigil');
      }
    });

    it('should refuse an argument beside it rather than answering', () => {
      // spawned, because this one is rendered by the framework's error
      // handler on its way to stderr rather than written by `run()`
      const result = spawnSync(
        process.execPath,
        [join(root, 'src', 'sigil.ts'), '--version', 'extra'],
        { cwd: root, encoding: 'utf-8' }
      );

      expect(result.stderr).toContain('extra');
      expect(result.stdout).not.toContain(version());
    });
  });

  describe('run()', () => {
    it('should print the version for --version', async () => {
      const out = captureStdout();
      try {
        await run(['--version']);
      } finally {
        out.restore();
      }
      expect(out.text.trim()).toBe(pkg.version);
    });

    it('should print help for --help', async () => {
      const out = captureStdout();
      try {
        await run(['--help']);
      } finally {
        out.restore();
      }
      expect(out.text).toContain('sigil');
      expect(out.text).toContain('--version');
    });

    it('should not print the version when it was not asked for', async () => {
      const out = captureStdout();
      try {
        await run([]);
      } finally {
        out.restore();
      }
      expect(out.text).not.toContain(pkg.version);
    });

    it('should print help when no command was named', async () => {
      // a CLI that is all subcommands has nothing to do without one, and
      // printing nothing at all tells the reader neither what went wrong nor
      // what is available
      const out = captureStdout();
      try {
        await run([]);
      } finally {
        out.restore();
      }

      expect(out.text).toContain('Usage: sigil');
      expect(out.text).toContain('check');
    });

    it('should print the same screen --help prints', async () => {
      // the two spellings of one question, and a second screen built another
      // way is a second thing to keep in agreement
      const bare = captureStdout();
      try {
        await run([]);
      } finally {
        bare.restore();
      }

      const asked = captureStdout();
      try {
        await run(['--help']);
      } finally {
        asked.restore();
      }

      expect(bare.text).toBe(asked.text);
    });

    it('should leave the exit code alone when it prints help for no command', async () => {
      // being asked what the program does and answering is not a failure
      const out = captureStdout();
      try {
        await run([]);
      } finally {
        out.restore();
      }
      expect(process.exitCode).toBeFalsy();
    });

    it('should answer --version rather than printing help', async () => {
      const out = captureStdout();
      try {
        await run(['--version']);
      } finally {
        out.restore();
      }

      expect(out.text.trim()).toBe(pkg.version);
      expect(out.text).not.toContain('Usage:');
    });

    it('should not print help when a command ran quietly', async () => {
      // `main()` hands back the state for a command whose `run` returned
      // nothing, so "nothing was named" and "something ran quietly" are told
      // apart by the command rather than by the return value
      const out = captureStdout();
      const err = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation((() => true) as typeof process.stderr.write);
      try {
        await run(['check', resolve(root, 'test/fixtures/app')]);
      } finally {
        out.restore();
        err.mockRestore();
      }

      expect(out.text).not.toContain('Usage: sigil');
    });
  });

  describe('package wiring', () => {
    it('should publish a bin and nothing else', () => {
      // it is an app rather than a library: `sigil build` emits an
      // executable, so there is no entry to import and no declaration to
      // import it with. Every subpath it used to publish -- `./build`,
      // `./template`, `./utilities` -- had exactly zero real importers, in
      // this repo or anywhere, and 33 KB of the old `dist` was their types
      expect(pkg.bin).toStrictEqual({ sigil: './dist/sigil.mjs' });
      expect(Object.keys(pkg.exports)).toStrictEqual(['./package.json']);
      expect(pkg).not.toHaveProperty('main');
      expect(pkg).not.toHaveProperty('types');
    });

    it('should not have to be told what its executable is called', () => {
      // `bin` already says, and it is not the package name: `@ttylabs/cli`
      // publishes `sigil`, so a build naming the file after the package
      // writes one the manifest does not point at
      expect(pkg.scripts.build).not.toContain('--name');
      expect(Object.keys(pkg.bin)).toStrictEqual(['sigil']);
    });

    it('should build itself', () => {
      // the acceptance test, as a line in a manifest: `pnpm build` is the
      // toolchain building the toolchain. Stage 0 is `node src/sigil.ts`,
      // which needs no build of its own -- that is what keeps a broken
      // build able to build its own fix
      expect(pkg.scripts.build).toContain('node src/sigil.ts build');
    });

    it('should leave its native dependencies as imports', () => {
      // nothing inlines a `.node`, so these have to stay imports and the
      // manifest has to declare them. `@ttylabs/sigil` is external for a
      // different reason: it is a real dependency npm installs, and
      // inlining it made the bundle four times the size. `@ttylabs/pty` is the
      // first kind (node-pty is native, and its manifest says it cannot be
      // inlined under Node) and `@ttylabs/mcp` the second: `sigil mcp` serves
      // the protocol layer an app's own `mcpCommand()` shares (SIG-1268). `@ttylabs/screenshot`
      // reads its fonts from beside its own `dist/`, which an inlined copy would lose (SIG-1287)
      const config = readSigilConfig(root);

      for (const dep of [
        '@ttylabs/mcp',
        '@ttylabs/pty',
        '@ttylabs/screenshot',
        '@ttylabs/sigil',
        'oxc-parser',
        'rolldown',
      ]) {
        expect(pkg.dependencies, dep).toHaveProperty(dep);
        expect(config.build?.external, dep).toContain(dep);
      }
    });

    it('should build with no options at all', () => {
      // what `sigil.json` bought: the options are facts about the app, so
      // they live beside it rather than in whoever happens to be typing the
      // command. `sigil build` empties the output directory itself, so there
      // is no `rimraf` either. What follows it is the launcher, which cannot be
      // `sigil build`'s output for the reason `scripts/build-launcher.mjs` gives (SIG-1152)
      expect(pkg.scripts.build).toBe('node src/sigil.ts build && node scripts/build-launcher.mjs');
    });

    it('should declare every dependency it has taken, and no more', () => {
      // the toolchain is a devDependency of an app rather than part of what
      // the app ships, so it may depend on whatever it needs -- a bundler, a
      // parser -- and what it *produces* still depends on nothing. That
      // licence is exactly what must not leak back into `@ttylabs/sigil`,
      // whose zero-dependency manifest is asserted by its own suite.
      //
      // Written out rather than counted, so that taking a new one is an edit
      // somebody makes on purpose and can be asked about in review.
      expect(Object.keys(pkg.dependencies).sort()).toEqual([
        '@ttylabs/mcp',
        '@ttylabs/pty',
        '@ttylabs/screenshot',
        '@ttylabs/sigil',
        'oxc-parser',
        'rolldown',
      ]);
    });

    it('should not make an install download what the bundle already inlined', () => {
      // the splice that compiles an app's templates rewrites source, and a
      // rolldown `transform` that returns code without a map is
      // `SOURCEMAP_BROKEN` *and* drops the module from the map -- measured. So
      // the rewrite is tracked by `magic-string`, the tool rollup and vite use
      // for it. It is plain JavaScript and `sigil.json` does not name it as
      // external, so `sigil build` inlines it: it is a devDependency, because a
      // production dependency nothing loads is a download every install of the
      // toolchain pays for. Should it ever become external, it has to move back
      const config = readSigilConfig(root);

      expect(pkg.dependencies).not.toHaveProperty('magic-string');
      expect(pkg.devDependencies).toHaveProperty('magic-string');
      expect(config.build?.external).not.toContain('magic-string');
    });
  });

  /**
   * Every dependency is pinned to an exact version, in every manifest in the
   * workspace.
   *
   * A caret means a fresh install and a six-month-old lockfile can resolve to
   * different trees, and for a native binary -- rolldown and oxc-parser both --
   * that is a different binary on somebody's machine with nothing in the diff
   * to point at. The lockfile pins the resolution; this pins what the manifest
   * *asks* for, which is what a range widens the moment anybody reinstalls
   * without one.
   *
   * Asserted rather than left to `.npmrc`, because `save-exact` is only seen by
   * whoever ran `pnpm add` -- a caret written by hand, or by a tool that does
   * not read it, arrives with nothing to stop it.
   */
  describe('pinned dependencies', () => {
    // every example is a workspace member with a manifest of its own, read off
    // the directory rather than listed: there is one per example and they are
    // the manifests most often written by copying another
    const examples = readdirSync(resolve(root, '../../examples'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `examples/${entry.name}/package.json`)
      .filter((path) => existsSync(resolve(root, '../..', path)));

    const manifests = [
      'package.json',
      'demos/package.json',
      'packages/sigil/package.json',
      'packages/cli/package.json',
      'packages/config-xml/package.json',
      'packages/config-yaml/package.json',
      'packages/create-sigil/package.json',
      'packages/highlight-tree-sitter/package.json',
      'packages/mcp/package.json',
      'packages/pty/package.json',
      'packages/screenshot/package.json',
      'website/package.json',
      // its own pnpm root rather than a workspace member (see `the benchmarks directory`
      // below), and held to the same rule: a competitor's version is a result's identity
      'benchmarks/package.json',
      ...examples,
    ].map((path) => ({
      json: JSON.parse(readFileSync(resolve(root, '../..', path), 'utf-8')) as Record<
        string,
        Record<string, string> | undefined
      >,
      path,
    }));

    it('should find every manifest it means to check', () => {
      // a path that stopped resolving would pass this suite by checking
      // nothing, which is the failure mode a list of paths has
      expect(examples.length).toBeGreaterThan(0);
      expect(manifests).toHaveLength(13 + examples.length);
      for (const { json, path } of manifests) {
        expect(json.name, `${path} has no name`).toBeDefined();
      }
    });

    it('should pin every dependency and devDependency exactly', () => {
      const ranged: string[] = [];

      for (const { json, path } of manifests) {
        for (const field of ['dependencies', 'devDependencies'] as const) {
          for (const [name, spec] of Object.entries(json[field] ?? {})) {
            // a workspace link is not a version range; it resolves to the
            // package in this repo whatever anybody publishes
            if (spec.startsWith('workspace:')) {
              continue;
            }
            // the benchmarks reach the built runtime by a link, because they are
            // not a workspace member and so have no `workspace:` to say it with.
            // Only to a package in this repository, and only from there
            if (path === 'benchmarks/package.json' && spec.startsWith('link:../packages/')) {
              continue;
            }
            // an npm alias is a name and an exact version, which is what pins the
            // lowest TypeScript for a test to compile with (SIG-1169)
            if (!/^(?:npm:[\w@/.-]+@)?\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(spec)) {
              ranged.push(`${path}: ${field}.${name} = ${spec}`);
            }
          }
        }
      }

      expect(ranged).toStrictEqual([]);
    });

    it('should leave a peer dependency as a range, because that is what one is', () => {
      // a peer declares what the toolchain *accepts* from the app rather than
      // what it installs, so pinning it would refuse an app on any other
      // TypeScript -- which is the opposite of the point
      expect(pkg.peerDependencies).toHaveProperty('typescript');
      expect(pkg.peerDependencies.typescript).toMatch(/^>=/);
    });

    it('should keep the lowest TypeScript a dev-only alias, pinned to the floor of the peer range', () => {
      // `typescript-5.4.test.ts` compiles with it (SIG-1169). It is installed so a
      // type-level regression on the floor fails a test, and it is in no `dependencies`
      // because nothing that ships needs it. `ncu` and Dependabot are told to leave it
      // alone, since either would otherwise move the floor to whatever is newest
      const cli = manifests.find(({ path }) => path === 'packages/cli/package.json')?.json;
      expect(cli?.devDependencies?.['typescript-5.4']).toBe('npm:typescript@5.4.5');
      expect(cli?.dependencies?.['typescript-5.4']).toBeUndefined();
      expect(pkg.peerDependencies.typescript).toBe('>=5.4.0');
      expect(pkg.scripts.ncu).toContain('-x typescript-5.4');
      // and so is Dependabot, the other thing that moves a version
      expect(readFileSync(resolve(root, '../../.github/dependabot.yml'), 'utf-8')).toMatch(
        /^\s+- dependency-name: 'typescript-5\.4'$/m
      );
      for (const { json, path } of manifests) {
        expect(json.dependencies?.['typescript-5.4'], path).toBeUndefined();
      }
    });

    it('should declare the runtime as a peer in every package that is built against it', () => {
      // a dependency publishes as an exact version, so an app on any other
      // release of `@ttylabs/sigil` gets a second copy nested under the package
      // (SIG-1104). `workspace:^` publishes as `^<version>` and the dev link
      // keeps the workspace resolving to this checkout
      // every published package but the runtime itself, and `create-sigil`: an
      // app is not built against it, and what it depends on is the toolchain it
      // runs (SIG-1431)
      const peered = manifests.filter(
        ({ path }) =>
          path.startsWith('packages/') &&
          path !== 'packages/sigil/package.json' &&
          path !== 'packages/create-sigil/package.json'
      );
      expect(peered.map(({ path }) => path)).toHaveLength(7);

      for (const { json, path } of peered) {
        expect(json.peerDependencies?.['@ttylabs/sigil'], `${path} peer`).toBe('workspace:^');
        // the toolchain is the one that keeps it as a dependency as well, because it
        // runs a runtime of its own while the peer says what the *app's* must be, and
        // `sigil build` checks the app's against it (SIG-1114). Everything else is
        // handed one by the app
        if (path === 'packages/cli/package.json') {
          expect(json.dependencies?.['@ttylabs/sigil'], `${path} dependency`).toBe('workspace:*');
        } else {
          expect(json.devDependencies?.['@ttylabs/sigil'], `${path} dev link`).toBe('workspace:*');
          expect(json.dependencies?.['@ttylabs/sigil'], `${path} dependency`).toBeUndefined();
        }
      }
    });

    it('should tell pnpm to keep writing exact versions', () => {
      const npmrc = readFileSync(resolve(root, '../../.npmrc'), 'utf-8');
      expect(npmrc).toMatch(/^save-exact=true$/m);
    });
  });

  /**
   * `benchmarks/` is a pnpm root of its own, and the point of that is that the
   * repository's own manifest never names what a benchmark compares against.
   *
   * Ink, React, Commander and the rest are the competitors; sigil's claim is that
   * it replaces them, and a root `package.json` that listed them would be a
   * repository that depends on what it says it replaces. So the stronger form
   * than "not a devDependency" is asserted: the root manifest names none of them,
   * the workspace file does not glob `benchmarks` in, and the lockfile has no
   * importer for it, so a plain `pnpm install` at the root does not install this
   * directory. What it does not say is that no competitor is in the root lockfile:
   * the website brings React and a toolchain dependency brings picocolors, for
   * their own reasons, and the lockfile is not asked about packages. Read from the
   * files rather than by running an install, which would write to the lockfile
   * this is asserting about.
   *
   * These tests need no install in `benchmarks/`. The benchmarks' own tests do,
   * and are run from there: see `benchmarks/README.md`.
   */
  describe('the benchmarks directory', () => {
    const repo = resolve(root, '../..');
    const benchmarks = (file: string) => resolve(repo, 'benchmarks', file);
    const manifest = JSON.parse(readFileSync(benchmarks('package.json'), 'utf-8')) as {
      private?: boolean;
      type?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const rootManifest = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    /** The globs under `packages:` in a pnpm-workspace.yaml, read line by line. */
    function workspaceGlobs(text: string): string[] {
      const lines = text.replace(/\r\n/g, '\n').split('\n');
      const start = lines.findIndex((line) => /^packages:\s*(\[\s*\])?\s*$/.test(line));
      expect(start, 'a packages: list').toBeGreaterThanOrEqual(0);
      const globs: string[] = [];
      for (const line of lines.slice(start + 1)) {
        // a blank line or a comment inside the list is still inside it; the list
        // ends at the next key, which starts in the first column
        if (/^\s*(#.*)?$/.test(line)) {
          continue;
        }
        const item = /^\s+-\s+['"]?([^'"#]+?)['"]?\s*(#.*)?$/.exec(line);
        if (!item) {
          break;
        }
        globs.push(item[1]!);
      }
      return globs;
    }

    /** Whether a workspace glob would take `dir` in: `*` is one segment, `**` is any. */
    function globMatches(glob: string, dir: string): boolean {
      // braces, classes, `?` and negation are things pnpm reads and this does not:
      // fail loudly on one rather than answer "no" about a glob it cannot read
      expect(glob, 'a workspace glob this test can read').not.toMatch(/[{}[\]?!()]/);
      const bare = glob.replace(/^\.\//, '').replace(/\/$/, '');
      const tail = bare.endsWith('/**') || bare === '**' ? '(?:/.*)?' : '';
      const pattern = (bare.endsWith('/**') ? bare.slice(0, -3) : bare)
        .split(/(\*\*\/|\*\*|\*)/)
        .map((part) =>
          part === '**/'
            ? '(?:.*/)?'
            : part === '**'
              ? '.*'
              : part === '*'
                ? '[^/]*'
                : escapeRegExp(part)
        )
        .join('');
      return new RegExp(`^${pattern}${tail}$`).test(dir);
    }

    it('should be a private ES module package that is a pnpm root of its own', () => {
      expect(manifest.private).toBe(true);
      expect(manifest.type).toBe('module');
      // an empty list is what stops pnpm walking up to the repository's workspace file
      expect(workspaceGlobs(readFileSync(benchmarks('pnpm-workspace.yaml'), 'utf-8'))).toEqual([]);
      expect(existsSync(benchmarks('pnpm-lock.yaml'))).toBe(true);
      // the `.npmrc` at the root is not read from here, and `save-exact` is
      // what keeps a `pnpm add` from writing a caret
      expect(readFileSync(benchmarks('.npmrc'), 'utf-8')).toMatch(/^save-exact=true$/m);
    });

    it('should not be a member of the root workspace', () => {
      const globs = workspaceGlobs(readFileSync(resolve(repo, 'pnpm-workspace.yaml'), 'utf-8'));

      // a glob that matched nothing would pass this by checking nothing
      expect(globs).toContain('packages/*');
      for (const glob of globs) {
        expect(globMatches(glob, 'benchmarks'), `${glob} takes benchmarks in`).toBe(false);
      }
      // and the lockfile it would otherwise have written has no importer for it
      const lock = readFileSync(resolve(repo, 'pnpm-lock.yaml'), 'utf-8');
      expect(lock).not.toMatch(/^ {2}benchmarks:/m);
      expect(lock).not.toContain('@ttylabs/benchmarks');
    });

    it('should know every glob shape that would take it in', () => {
      // the matcher above is only worth trusting if it refuses what it should
      for (const glob of [
        'benchmarks',
        'benchmarks/',
        './benchmarks',
        '*',
        '**',
        'bench*',
        '**/*',
        '*/**',
        '**/benchmarks',
        'benchmarks/**',
        './**',
        'benchmarks/**/',
      ]) {
        expect(globMatches(glob, 'benchmarks'), glob).toBe(true);
      }
      for (const glob of ['packages/*', 'demos', 'examples/*', 'benchmarks/*', 'website']) {
        expect(globMatches(glob, 'benchmarks'), glob).toBe(false);
      }
    });

    it('should read a packages list with a comment or a blank line in it, and refuse a glob it cannot read', () => {
      expect(workspaceGlobs("packages:\n  - 'a'\n\n  # why\n  - 'benchmarks'\nother: 1\n")).toEqual(
        ['a', 'benchmarks']
      );
      for (const glob of ['{benchmarks,demos}', 'benchmark?', '[b]enchmarks', '!benchmarks']) {
        expect(() => globMatches(glob, 'benchmarks'), glob).toThrow();
      }
    });

    it('should leave the root manifest naming nothing a benchmark installs', () => {
      const own = new Set([
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.devDependencies ?? {}),
      ]);
      // the runner is the one thing both may name, and they must agree on it: a
      // benchmark of sigil run on a different vitest than the suite is a second
      // toolchain to keep in step
      const shared = ['vitest'];
      const rootNames = [
        ...Object.keys(rootManifest.dependencies ?? {}),
        ...Object.keys(rootManifest.devDependencies ?? {}),
      ];

      expect(own.size).toBeGreaterThan(0);
      expect(rootNames.filter((name) => own.has(name) && !shared.includes(name))).toEqual([]);
      for (const name of shared) {
        expect(manifest.devDependencies?.[name], name).toBe(rootManifest.devDependencies?.[name]);
      }
    });

    it('should leave the root manifest naming none of the packages sigil is compared with', () => {
      // a list rather than only the check above, which reads what the benchmarks
      // name today: a competitor added to the root first would pass that one
      const competitors = [
        '@clack/prompts',
        '@inquirer/prompts',
        '@oclif/core',
        '@opentui/core',
        'ansis',
        'cac',
        'chalk',
        'citty',
        'cli-progress',
        'cli-table3',
        'cli-truncate',
        'clipanion',
        'colorette',
        'commander',
        'debug',
        'dotenv',
        'enquirer',
        'fast-string-width',
        'get-east-asian-width',
        'ink',
        'ink-select-input',
        'ink-text-input',
        'inquirer',
        'kleur',
        'minimist',
        'mri',
        'oclif',
        'ora',
        'picocolors',
        'prompts',
        'react',
        'slice-ansi',
        'string-width',
        'strip-ansi',
        'wrap-ansi',
        'yargs',
        'yargs-parser',
      ];
      const rootNames = [
        ...Object.keys(rootManifest.dependencies ?? {}),
        ...Object.keys(rootManifest.devDependencies ?? {}),
      ];

      expect(rootNames.length).toBeGreaterThan(0);
      expect(rootNames.filter((name) => competitors.includes(name))).toEqual([]);
    });

    it('should pin what every footprint stack installs, and keep its lockfile in step', () => {
      // the footprint suite installs each stack from the manifest and lockfile beside it, so
      // a range here is a stack whose weight moves with the registry. They are not in the
      // manifest list above because that is a fixed one and these are found by looking
      const stacks = resolve(repo, 'benchmarks', 'suites', 'footprint', 'stacks');
      const names = readdirSync(stacks, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);

      // a directory that moved would pass this by checking nothing
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        const read = (file: string) =>
          JSON.parse(readFileSync(resolve(stacks, name, file), 'utf-8')) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
            packages?: Record<string, { dependencies?: Record<string, string> }>;
          };
        const stack = read('package.json');
        const lock = read('package-lock.json');

        expect(stack.devDependencies, name).toBeUndefined();
        expect(Object.keys(stack.dependencies ?? {}).length, name).toBeGreaterThan(0);
        for (const [dependency, spec] of Object.entries(stack.dependencies ?? {})) {
          // exact, a prerelease included: `@lydell/node-pty` publishes only betas
          expect(spec, `${name}: ${dependency}`).toMatch(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/);
        }
        expect(lock.packages?.['']?.dependencies, `${name}'s lockfile`).toEqual(stack.dependencies);
      }
    });

    it('should reach the built runtime by a link, as an app would', () => {
      // through `exports`, into `dist/`: the thing the benchmarks exist to measure
      expect(manifest.dependencies?.['@ttylabs/sigil']).toBe('link:../packages/sigil');
    });
  });

  /**
   * The workflows are the other half of what gets installed: an action is code
   * that runs with the job's token, and the publish job's token can publish.
   * So the same rule as the manifests, plus the three ways a workflow hands an
   * attacker the token. Read line by line rather than through a YAML parser,
   * which this package does not have, by the reader `new.test.ts` holds the
   * scaffolded release workflow to as well (`workflow.ts`); the shapes asserted
   * on are the ones the two workflows actually use, and each assertion first
   * checks it found something to assert on.
   */
  describe('the workflows', () => {
    const dir = resolve(root, '../../.github/workflows');
    const workflows = readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .map((file) => {
        const text = readFileSync(join(dir, file), 'utf-8');
        return { file, text, workflow: readWorkflow(text) };
      });

    const publishJobs = workflows.find(({ file }) => file === 'publish.yml')?.workflow.jobs;
    const buildJob = publishJobs?.get('build')?.lines ?? [];
    const publishJob = publishJobs?.get('publish')?.lines ?? [];
    const publishSteps = publishJobs?.get('publish')?.steps ?? [];
    const step = (name: string) => publishSteps.find((s) => s.name === name)?.lines ?? [];

    it('should find every workflow', () => {
      expect(workflows.map(({ file }) => file).sort()).toEqual([
        'benchmarks.yml',
        'publish.yml',
        'test.yml',
        'website.yml',
      ]);
    });

    it('should pin every action to a commit SHA and name its release', () => {
      const uses = workflows.flatMap(({ file, workflow }) =>
        usesOf(allLines(workflow)).map((value) => ({ file, value }))
      );

      expect(uses.length).toBeGreaterThan(5);
      // the one definition of "pinned", which `new.test.ts` holds the
      // scaffolded workflow to as well (SIG-626)
      expect(
        uses
          .filter(({ value }) => unpinned(value) !== undefined)
          .map((u) => `${u.file}: ${u.value}`)
      ).toStrictEqual([]);
    });

    it('should keep a fork and a dependency bot off the self-hosted runners', () => {
      const jobs = workflows.flatMap(({ file, workflow }) =>
        [...workflow.jobs.values()]
          .filter(({ head }) => head.some((line) => /^\s+runs-on:.*self-hosted/.test(line)))
          .map(({ name, head }) => ({ job: `${file} ${name}`, head }))
      );
      // `bench` is started by hand and by nothing else, which the test of the
      // benchmarks workflow holds. A third job here has to answer for itself
      expect(jobs.map(({ job }) => job)).toStrictEqual(['benchmarks.yml bench', 'test.yml test']);

      // the expression, evaluated: what it uses of GitHub's syntax means the same
      // in JavaScript once a missing property is null rather than an error
      const line =
        jobs.find(({ job }) => job === 'test.yml test')?.head.find((l) => l.includes('runs-on:')) ??
        '';
      const expression = /^ {4}runs-on: \$\{\{ (.+) \}\}$/.exec(line)?.[1] ?? '';
      expect(expression).not.toBe('');
      const evaluate = new Function(
        'github',
        'matrix',
        'fromJSON',
        `return ${expression
          .replaceAll('matrix.self-hosted', "matrix['self-hosted']")
          .replace(/(?<=pull_request(?:\.\w+)*)\./g, '?.')}`
      ) as (github: unknown, matrix: unknown, fromJSON: unknown) => unknown;
      const runsOn = (pull_request?: unknown) =>
        evaluate(
          { event: { pull_request }, actor: 'cb1kenobi' },
          { os: 'macos-latest', 'self-hosted': '["self-hosted"]' },
          JSON.parse
        );
      const pull = (login: string, fork: boolean) => ({
        head: { repo: { fork } },
        user: { login },
      });

      expect(runsOn()).toStrictEqual(['self-hosted']);
      expect(runsOn(pull('cb1kenobi', false))).toStrictEqual(['self-hosted']);
      expect(runsOn(pull('stranger', true))).toBe('macos-latest');
      // a platform with no machine of its own, whose matrix entry has no labels
      expect(
        evaluate({ event: {} }, { os: 'ubuntu-latest', 'self-hosted': undefined }, JSON.parse)
      ).toBe('ubuntu-latest');
      // with somebody else as the actor, as after a push to the bot's branch
      expect(runsOn(pull('dependabot[bot]', false))).toBe('macos-latest');
    });

    it('should install pnpm somewhere of its own in a job that can run self-hosted', () => {
      // each self-hosted machine runs up to three jobs at once under one home
      // directory, and `pnpm/action-setup` installs into `~/setup-pnpm` unless
      // told otherwise: two jobs that started together raced on it and one
      // failed with `ENOTEMPTY` before a test ran (SIG-1139)
      const steps = workflows.flatMap(({ file, workflow }) =>
        [...workflow.jobs.values()]
          .filter(({ head }) => head.some((line) => /^\s+runs-on:.*self-hosted/.test(line)))
          .flatMap(({ name, steps }) =>
            steps
              .filter((s) => s.lines.some((line) => line.includes('uses: pnpm/action-setup@')))
              .map((s) => ({ job: `${file} ${name}`, lines: s.lines }))
          )
      );

      expect(steps.map(({ job }) => job)).toStrictEqual(['benchmarks.yml bench', 'test.yml test']);
      for (const { job, lines } of steps) {
        expect(
          lines.some((line) => /^\s+dest: \$\{\{ runner\.temp \}\}\//.test(line)),
          job
        ).toBe(true);
      }
    });

    it('should install Bun under a home of its own in a job that can run self-hosted', () => {
      // `oven-sh/setup-bun` has no `dest` and installs into `~/.bun/bin`, which
      // the three runners on a self-hosted machine share: the pnpm race above,
      // waiting for the first install or a bump of `bun-version`. It reads `~`
      // from `HOME`, so the step points that at the job's own `runner.temp`
      const steps = workflows.flatMap(({ file, workflow }) =>
        [...workflow.jobs.values()]
          .filter(({ head }) => head.some((line) => /^\s+runs-on:.*self-hosted/.test(line)))
          .flatMap(({ name, steps }) =>
            steps
              .filter((s) => s.lines.some((line) => line.includes('uses: oven-sh/setup-bun@')))
              .map((s) => ({ job: `${file} ${name}`, lines: s.lines }))
          )
      );

      expect(steps.map(({ job }) => job)).toStrictEqual(['test.yml test']);
      for (const { job, lines } of steps) {
        expect(
          lines.some((line) => /^\s+HOME: \$\{\{ runner\.temp \}\}\s*$/.test(line)),
          job
        ).toBe(true);
      }
    });

    it('should run pnpm test:leaks in a job that fails the workflow on a leak', () => {
      // a leaked temp directory is a test that passes and leaves something
      // behind, so nothing in the matrix fails on it; only the script that
      // counts what a run left does, and it did not run anywhere until SIG-1164
      const jobs = [...(workflows.find(({ file }) => file === 'test.yml')?.workflow.jobs ?? [])];
      const leaks = jobs.filter(([, job]) =>
        runBlocks(job.lines).some((block) => /^\s*pnpm test:leaks\s*$/m.test(block))
      );

      expect(leaks.map(([id]) => id)).toStrictEqual(['leaks']);
      const [, job] = leaks[0];
      // on both platforms a cleanup behaves differently on, and a step that
      // may fail without failing the job would make the check a report
      const text = job.lines.join('\n');
      expect(text).toMatch(/os: \[ubuntu-latest, windows-latest\]/);
      expect(text).not.toMatch(/continue-on-error/);
      // the root script is what the job names: a rename has to reach both
      expect(
        JSON.parse(readFileSync(resolve(root, '../../package.json'), 'utf-8')).scripts
      ).toMatchObject({
        'test:leaks': 'node scripts/temp-leaks.mjs',
      });
    });

    it('should run the benchmarks by hand, on the x64 Linux machine, over what the tests build', () => {
      // a number is worth quoting from a run somebody chose to make on a quiet
      // machine, and this workflow must not take a fork's pull request to one, so
      // it has no trigger but the button (SIG-1351). That keeps no fork off the
      // machine, which is the runner's job-started hook (SIG-1401)
      const bench = workflows.find(({ file }) => file === 'benchmarks.yml');
      // the keys under `on:`, which run to the next line that starts a top-level key;
      // split as the reader splits, since a Windows checkout ends each line with \r\n
      const lines = bench?.text.split(/\r?\n/) ?? [];
      const from = lines.indexOf('on:') + 1;
      const to = lines.findIndex((line, at) => at >= from && /^\S/.test(line));
      const triggers = from > 0 ? lines.slice(from, to === -1 ? undefined : to) : [];

      expect(triggers.filter((line) => /^ {2}\w/.test(line))).toStrictEqual([
        '  workflow_dispatch:',
      ]);
      const job = bench?.workflow.jobs.get('bench');
      expect(job?.head).toContain('    runs-on: [self-hosted, Linux, X64, bench]');
      expect(
        job?.head.some((line) => /^ {4}timeout-minutes:\s*\d+\s*$/.test(line)),
        'bench has no timeout-minutes'
      ).toBe(true);

      // the same packages as the correctness job, which is the one that fails when
      // a suite starts to read a package the list lacks
      const filters = (file: string, id: string) =>
        workflows
          .find((w) => w.file === file)
          ?.workflow.jobs.get(id)
          ?.steps.find((step) => step.name === 'Build what the benchmarks read')
          ?.lines.filter((line) => line.includes('--filter='))
          .map((line) => line.trim());

      expect(filters('test.yml', 'benchmarks')?.length).toBeGreaterThan(0);
      expect(filters('benchmarks.yml', 'bench')).toStrictEqual(filters('test.yml', 'benchmarks'));
    });

    it('should give every test.yml job a limit, and end a silent run, well inside six hours', () => {
      // a job with none holds its runner for GitHub's six hours, and a macOS job
      // did, silent, for four until it was cancelled by hand (SIG-1254)
      const jobs = [...(workflows.find(({ file }) => file === 'test.yml')?.workflow.jobs ?? [])];

      expect(jobs.map(([id]) => id).sort()).toStrictEqual([
        'benchmarks',
        'changes',
        'check',
        'leaks',
        'test',
      ]);
      for (const [id, job] of jobs) {
        const minutes = job.head
          .map((line) => /^ {4}timeout-minutes:\s*(\d+)\s*$/.exec(line)?.[1])
          .find((found) => found !== undefined);

        expect(minutes, `${id} has no timeout-minutes`).toBeDefined();
        // above the slowest job seen (17 minutes with coverage on Windows, so a slow runner
        // is not cut off) and a fraction of the six hours a hang would otherwise take
        expect(Number(minutes), id).toBeLessThanOrEqual(60);
      }
      for (const id of ['test', 'leaks']) {
        const minutes = jobs.find(([name]) => name === id)?.[1].head.join('\n');

        expect(
          Number(/timeout-minutes:\s*(\d+)/.exec(minutes ?? '')?.[1]),
          id
        ).toBeGreaterThanOrEqual(30);
      }

      // and the run that runs the suite names how long it may be silent: the limit is
      // what turns a hang into a failure that names the file, which the job's own
      // limit cannot do
      const run = jobs
        .find(([id]) => id === 'test')?.[1]
        .steps.find((step) => step.name === 'Run tests');
      const limit = Number(
        /^\s+SIGIL_TEST_STALL_MS:\s*(\d+)\s*$/m.exec(run?.lines.join('\n') ?? '')?.[1]
      );

      expect(limit).toBeGreaterThanOrEqual(5 * 60_000);
      expect(limit).toBeLessThanOrEqual(15 * 60_000);
    });

    it('should put no expression inside a run block', () => {
      // an expression is pasted into the script text before the shell parses
      // it, so a value holding a quote becomes shell; pass it through `env`
      for (const { file, workflow } of workflows) {
        expect(runBlocks(allLines(workflow)).length, file).toBeGreaterThan(0);
        expect(expressionsInRun(workflow), file).toStrictEqual([]);
      }
    });

    it('should refuse an inline `- run:` step holding an expression, in each workflow', () => {
      // a step that opens with `run:` has no `name:`, so nothing keyed by name
      // finds it: the check has to be asked of every step
      for (const { file, text } of workflows) {
        expect(expressionsInRun(readWorkflow(text)), file).toStrictEqual([]);
        const found = expressionsInRun(readWorkflow(withInlineRunExpression(text)));
        expect(found, file).toHaveLength(1);
        expect(found[0], file).toContain('- run: echo');
      }
    });

    it('should read no secret in any workflow', () => {
      // the publish authenticates by trusted publishing (SIG-1117), so the npm
      // token it used to read is gone, and nothing else ever needed one
      const reads = workflows.flatMap(({ file, workflow }) =>
        [...workflow.jobs.values()].flatMap(({ name, lines }) =>
          lines.some((line) => line.includes('secrets.')) ? [`${file} ${name}`] : []
        )
      );

      expect(reads).toStrictEqual([]);
      // and none outside a job either, where every job would get it
      for (const { file, workflow } of workflows) {
        expect(outsideSteps(workflow, /secrets\./), file).toStrictEqual([]);
      }
    });

    it('should publish by trusted publishing, from a GitHub-hosted runner', () => {
      // npm's trusted publishing runs only on GitHub's own runners, so the
      // publish job must not follow the tests onto the self-hosted machines
      expect(publishJob).toContain('    runs-on: ubuntu-latest');
      // no token anywhere in the job, and no `registry-url`, whose `.npmrc`
      // authenticates with `NODE_AUTH_TOKEN` rather than the OIDC exchange
      expect(
        publishJob.filter((line) => /NODE_AUTH_TOKEN|NPM_TOKEN|registry-url|_authToken/.test(line))
      ).toStrictEqual([]);
      // the publish names the registry `check-release.mjs` asks, so the two
      // cannot disagree about where the versions are
      const registry = /const REGISTRY = '([^']+)'/.exec(
        readFileSync(resolve(root, '../../scripts/check-release.mjs'), 'utf-8')
      )?.[1];
      expect(registry).toBe('https://registry.npmjs.org/');
      expect(runBlocks(step('Publish to npm')).join('\n')).toContain(`--registry ${registry}`);
    });

    it('should refuse a secret a job holds after its steps, in each workflow', () => {
      // the shape that was attributed to the last step: a key that follows the
      // steps list is the job's, and gives every step the secret
      for (const { file, text } of workflows) {
        expect(outsideSteps(readWorkflow(text), /secrets\./), file).toStrictEqual([]);
        const [found, ...rest] = outsideSteps(
          readWorkflow(withSecretAfterSteps(text)),
          /secrets\./
        );
        expect(found, file).toContain('after its steps');
        expect(rest, file).toStrictEqual([]);
      }
    });

    it('should give id-token to the publish job alone, after the build job', () => {
      const grants = workflows.flatMap(({ file, workflow }) => [
        ...workflow.outside
          .filter((line) => line.includes('id-token'))
          .map(() => `${file} (every job)`),
        ...[...workflow.jobs.values()].flatMap(({ name, lines }) =>
          lines.some((line) => line.includes('id-token')) ? [`${file} ${name}`] : []
        ),
      ]);

      expect(grants).toStrictEqual(['publish.yml publish']);
      expect(publishJob).toContain('    needs: build');
      // neither job needs git credentials, and the build job's archive must not
      // be able to carry them
      const checkouts = [...(publishJobs?.values() ?? [])]
        .flatMap((job) => job.steps)
        .filter((s) => s.lines.some((line) => line.includes('uses: actions/checkout@')));
      expect(checkouts).toHaveLength(2);
      for (const checkout of checkouts) {
        expect(checkout.lines).toContain('          persist-credentials: false');
      }
    });

    it('should give write access to the website deploy job alone, which runs no package code', () => {
      const writes = workflows.flatMap(({ file, workflow }) => [
        ...workflow.outside
          .filter((line) => /contents:\s*write|write-all/.test(line))
          .map(() => `${file} (every job)`),
        ...[...workflow.jobs.values()].flatMap(({ name, lines }) =>
          lines.some((line) => /contents:\s*write|write-all/.test(line)) ? [`${file} ${name}`] : []
        ),
      ]);
      expect(writes).toStrictEqual(['website.yml deploy']);

      const jobs = workflows.find(({ file }) => file === 'website.yml')?.workflow.jobs;
      const deploy = jobs?.get('deploy')?.lines ?? [];
      expect(deploy).toContain('    needs: build');
      expect(runBlocks(deploy).length).toBeGreaterThan(0);
      // it handles the built site as files: no checkout, no install, nothing run from it
      expect(usesOf(deploy).map((value) => value.split('@')[0])).toStrictEqual([
        'actions/download-artifact',
      ]);
      expect(
        runBlocks(deploy).filter((block) => /\b(?:pnpm|npm|npx|node|bun)\b/.test(block))
      ).toStrictEqual([]);
      // and the job that does run package code leaves no credentials for it to find
      const checkout = jobs
        ?.get('build')
        ?.steps.find((s) => s.lines.some((line) => line.includes('uses: actions/checkout@')));
      expect(checkout?.lines).toContain('          persist-credentials: false');
    });

    it('should run no package code in the job that holds the token', () => {
      // every package's `prepublishOnly` is `pnpm run build`, and under pnpm
      // 12 `--ignore-scripts` is the one thing that stops `pnpm -r publish`
      // running it with the token in the environment
      const publish = runBlocks(step('Publish to npm')).join('\n');
      expect(publish).toContain('pnpm -r publish');
      expect(publish).toContain('--ignore-scripts');
      expect(publish).toContain('--provenance');

      // and nothing else in the job installs or runs anything of a package's
      const blocks = runBlocks(publishJob);
      expect(blocks.length).toBeGreaterThan(3);
      // a tool in command position: at the start of a line, after a separator,
      // in a `$(...)`, or after `if`, `then`, `do` or `!`
      const command = /(?:^|[\n;&|(]|\b(?:if|then|do)\b|!)\s*(pnpm|npm|npx|node)\b([^\n|;&)]*)/g;
      const invocations = blocks.flatMap((block) =>
        [...block.matchAll(command)].map(([, tool, rest]) => `${tool}${rest}`.trim())
      );
      expect(
        invocations.filter(
          (call) =>
            !/^pnpm -r publish$/.test(call) &&
            !/^node (?:-p|-e)\b/.test(call) &&
            !/^node scripts\/unpack-build-output\.mjs "\$RUNNER_TEMP\/build-output"$/.test(call)
        )
      ).toStrictEqual([]);
      expect(publishJob.filter((line) => /run_install|run-install/.test(line))).toStrictEqual([]);

      // what it publishes is a clean build, not what a cached one left behind
      expect(buildJob).toContain('        run: pnpm build --force');
    });

    it('should unpack the build output only through the member filter', () => {
      const text = publishJob.join('\n');
      const names = publishSteps.map((s) => s.name);

      // uploaded and downloaded as one file, so nothing unzips it, into a
      // directory outside the checkout
      expect(buildJob).toContain('          archive: false');
      expect(step('Download the build output')).toContain('          skip-decompress: true');
      expect(step('Download the build output')).toContain(
        '          path: ${{ runner.temp }}/build-output'
      );
      // unpacked by the script that refuses anything but dist and registry
      expect(runBlocks(step('Unpack the build output')).map((block) => block.trim())).toStrictEqual(
        ['node scripts/unpack-build-output.mjs "$RUNNER_TEMP/build-output"']
      );
      // and checked afterwards: nothing tracked changed, nothing new outside
      const backstop = runBlocks(step('Check the checkout holds nothing but build output')).join(
        '\n'
      );
      expect(backstop).toContain('if ! git diff --exit-code');
      expect(backstop).toContain('git ls-files -z --others --exclude-standard');
      expect(backstop).toContain(
        "git ls-files -z --others --ignored --exclude-standard | grep -zvE '^packages/[^/]+/(dist|registry)/'"
      );
      // and by nothing else that could extract it
      expect(
        runBlocks(publishJob).filter((block) => /\b(?:tar|unzip|bsdtar|7z)\b/.test(block))
      ).toStrictEqual([]);
      // in this order: the publish after every check of what arrived
      const order = [
        'Download the build output',
        'Unpack the build output',
        'Check the checkout holds nothing but build output',
        'Check every published file is present',
        'Publish to npm',
      ].map((name) => names.indexOf(name));
      expect(order).toStrictEqual([...order].sort((a, b) => a - b));
      expect(order).not.toContain(-1);
      expect(text).toContain('download-artifact');
    });

    describe.skipIf(process.platform === 'win32')('the checkout backstop, run', () => {
      // the block scalar's lines, without the `|` that introduced it
      const [indicator, ...body] = runBlocks(
        step('Check the checkout holds nothing but build output')
      )[0].split('\n');
      const script = body.join('\n');

      it('should find the script it runs', () => {
        expect(indicator.trim()).toBe('|');
        expect(script).toContain('git ls-files');
      });
      let repo: string;

      function git(...args: string[]) {
        const result = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], {
          cwd: repo,
          encoding: 'utf-8',
          env: Object.fromEntries(
            Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
          ),
        });
        expect(result.status, result.stderr).toBe(0);
      }

      function backstop() {
        return spawnBashSync('bash', ['-e', '-c', script], { cwd: repo });
      }

      beforeEach(() => {
        repo = mkdtempSync(join(tmpdir(), 'sigil-backstop-'));
        mkdirSync(join(repo, 'packages/sigil'), { recursive: true });
        writeFileSync(join(repo, '.gitignore'), 'dist/\nregistry/\nnode_modules/\n');
        writeFileSync(join(repo, '.npmrc'), 'save-exact=true\n');
        writeFileSync(join(repo, 'packages/sigil/package.json'), '{}');
        git('init', '-q');
        git('add', '.');
        git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init');
        mkdirSync(join(repo, 'packages/sigil/dist'));
        writeFileSync(join(repo, 'packages/sigil/dist/index.mjs'), '');
      });

      afterEach(() => {
        rmSync(repo, { force: true, recursive: true });
      });

      it('should pass build output whose names git would quote', () => {
        // a non-ASCII name and a `"` are both C-quoted by git without `-z`,
        // and a quoted name does not start with `packages/`
        writeFileSync(join(repo, 'packages/sigil/dist/é.mjs'), '');
        writeFileSync(join(repo, 'packages/sigil/dist/a"b.mjs'), '');
        mkdirSync(join(repo, 'packages/sigil/registry'));
        writeFileSync(join(repo, 'packages/sigil/registry/x.json'), '');

        const result = backstop();
        expect(result.stdout).toBe('');
        expect(result.status).toBe(0);
      });

      it('should fail on a tracked file changed, a new file, or an ignored one elsewhere', () => {
        writeFileSync(join(repo, '.npmrc'), 'registry=http://registry.npmjs.org/\n');
        expect(backstop().stdout).toContain('::error::unpacking changed tracked files');
        writeFileSync(join(repo, '.npmrc'), 'save-exact=true\n');
        expect(backstop().status).toBe(0);

        writeFileSync(join(repo, 'pnpm-workspace.yaml'), '');
        expect(backstop().stdout).toContain('outside the build output: pnpm-workspace.yaml');
        rmSync(join(repo, 'pnpm-workspace.yaml'));

        mkdirSync(join(repo, 'node_modules'));
        writeFileSync(join(repo, 'node_modules/x.js'), '');
        const result = backstop();
        expect(result.stdout).toContain(
          '::error::ignored files outside the build output: node_modules/x.js'
        );
        expect(result.status).toBe(1);
      });
    });
  });

  /**
   * What each published package actually puts in its tarball, asked of the
   * tool that publishes it.
   *
   * Read off `packages/` rather than listed, for the reason `the root build
   * filter` reads it: a sixth package joins these checks or fails them, and it
   * cannot be left out quietly.
   */
  describe('what every package publishes', () => {
    const packagesDir = resolve(root, '..');
    const published = readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const dir = resolve(packagesDir, entry.name);
        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as {
          license?: string;
          name: string;
          private?: boolean;
        };
        return { dir, manifest, name: manifest.name };
      })
      .filter(({ manifest }) => manifest.private !== true);

    it('should find every package it means to check', () => {
      // a scan that stopped finding them would pass everything below by
      // checking nothing
      expect(published.map(({ name }) => name).sort()).toStrictEqual([
        '@ttylabs/cli',
        '@ttylabs/config-xml',
        '@ttylabs/config-yaml',
        '@ttylabs/create-sigil',
        '@ttylabs/highlight-tree-sitter',
        '@ttylabs/mcp',
        '@ttylabs/pty',
        '@ttylabs/screenshot',
        '@ttylabs/sigil',
      ]);
    });

    it.each(published.map(({ dir, manifest, name }) => [name, dir, manifest] as const))(
      'should carry the license its manifest names: %s',
      (_name, dir, manifest) => {
        // MIT asks for the notice to accompany every copy, and a tarball is a
        // copy. The file is the repository root's, which pnpm packs for a
        // package with none of its own -- so there is one LICENSE to keep
        // current rather than six that can drift apart
        expect(manifest.license).toBe('MIT');
        expect(packList(dir)).toContain('LICENSE');
        expect(readFileSync(resolve(root, '../../LICENSE'), 'utf-8')).toContain(
          'Permission is hereby granted, free of charge'
        );
      }
    );

    /**
     * What an agent is pointed at inside an installed package: the skills, and
     * the instructions `sigil new` reads out of the runtime to write a new app's
     * `AGENTS.md`. `skills.test.ts` reads the manifests' `files` for every file a
     * skill links to; this asks the publisher about the ones whose absence breaks
     * something, because a `files` entry is not the only way a file stays out.
     */
    const POINTED_AT: Readonly<Record<string, readonly string[]>> = {
      '@ttylabs/cli': ['skills/sigil-cli/SKILL.md'],
      '@ttylabs/sigil': ['docs/agents.md', 'skills/sigil/SKILL.md'],
    };

    it.each(
      published
        .filter(({ name }) => Object.hasOwn(POINTED_AT, name))
        .map(({ dir, name }) => [name, dir] as const)
    )('should ship the files an agent is pointed at: %s', (name, dir) => {
      const list = packList(dir);
      for (const file of POINTED_AT[name]!) {
        expect(list, file).toContain(file);
      }
    });

    it.each(published.map(({ dir, name }) => [name, dir] as const))(
      'should ship no raw control character: %s',
      (_name, dir) => {
        // a raw `ESC` in a shipped file is a sequence waiting for something to
        // print it, and Node prints the offending source line on an uncaught
        // error -- so a crash anywhere inside a bundle wrote `ESC ] 8 ; ;` to
        // the user's terminal and left every line after it inside a hyperlink
        // nothing closed. `@ttylabs/sigil` and `@ttylabs/cli` escape them as
        // they build; the other three minify with nothing doing so, and are
        // clean only because nothing they hold folds into one yet. Every file
        // under `dist/` is read, declarations included, since all of it ships
        const dist = join(dir, 'dist');
        const files = readdirSync(dist, { encoding: 'utf8', recursive: true }).filter((name) =>
          statSync(join(dist, name)).isFile()
        );
        expect(files.length, `nothing in ${dist}; run \`pnpm build\``).toBeGreaterThan(0);

        const found: string[] = [];
        for (const name of files) {
          const counts = controlCharacters(readFileSync(join(dist, name), 'utf8'));
          if (counts.size > 0) {
            const report = [...counts]
              .map(
                ([code, count]) => `U+${code.toString(16).toUpperCase().padStart(4, '0')} x${count}`
              )
              .join(', ');
            found.push(`${name}: ${report}`);
          }
        }

        expect(found).toStrictEqual([]);
      }
    );
  });

  describe('the fixtures', () => {
    const fixtures = resolve(root, 'test/fixtures');

    /**
     * Every file under `test/fixtures` that a test does not write.
     *
     * `node_modules` and `out` are skipped rather than walked and filtered
     * afterwards, and that is a race and not tidiness: `sigil build` writes its
     * scratch output under `node_modules/.sigil/<hash>` and removes it when it
     * finishes, so a build in another test file's worker deletes a directory
     * between this walk listing it and reading it -- `ENOENT: scandir`, on a
     * run that passed when repeated. What the walk misses is nothing the test
     * below looks at, since it excludes exactly these two from what it asserts.
     */
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);

        if (!entry.isDirectory()) {
          return [path];
        }

        return entry.name === 'node_modules' || entry.name === 'out' ? [] : walk(path);
      });
    })(fixtures);

    /**
     * The ones git refuses to track.
     *
     * `check-ignore` exits 1 when it matched nothing, which is the good case
     * here rather than a failure to run.
     */
    const ignored = (() => {
      const result = spawnSync('git', ['check-ignore', '--stdin'], {
        cwd: resolve(root, '../..'),
        encoding: 'utf-8',
        input: files.join('\n'),
      });
      return result.stdout
        .split('\n')
        .filter(Boolean)
        .map((path) => path.replaceAll('\\', '/'));
    })();

    it('should find the fixtures it means to check', () => {
      // a walk that stopped finding anything would pass the test below by
      // checking nothing, which is the failure mode a directory scan has
      expect(files.length).toBeGreaterThan(20);
    });

    it('should track every fixture that is an input', () => {
      // `dist` and `node_modules` in the root .gitignore are unanchored, so
      // they match at any depth -- including a fixture whose whole point is
      // to be called one of them. `discover/built-app/dist/cli.mjs` was
      // caught by that: absent from a clone, present for whoever generated
      // it once, so the suite was green locally and red in CI with an error
      // that named the discovery code rather than the missing file.
      //
      // What may legitimately be ignored is output a test writes, and the
      // two places that happens say so with a `.gitignore` of their own or
      // sit under a `node_modules` this repo never commits into.
      const unexpected = ignored.filter(
        (path) => !path.includes('/out/') && !path.includes('/node_modules/')
      );
      expect(unexpected).toStrictEqual([]);
    });

    it('should track the built-app fixture in particular', () => {
      // the one that actually broke, named so that a future change to the
      // negation above fails on the case rather than on the rule
      expect(existsSync(join(fixtures, 'discover/built-app/dist/cli.mjs'))).toBe(true);
      expect(ignored.some((path) => path.includes('built-app/dist'))).toBe(false);
    });
  });

  describe('the root build filter', () => {
    // `pnpm test` and `pnpm coverage` build the packages before vitest runs,
    // because `the built bin` above reads `dist/`. The filter that picks those
    // packages is the one thing between a green suite and four failures whose
    // message points at the wrong cause.
    const rootPkg = JSON.parse(readFileSync(resolve(root, '../../package.json'), 'utf-8')) as {
      scripts: Record<string, string>;
    };

    const filtered = ['test', 'coverage'];

    it('should not quote an argument the way only a POSIX shell understands', () => {
      // pnpm runs a script through `cmd.exe` on Windows, which does not strip
      // single quotes -- so `--filter='./packages/*'` arrived at turbo with the
      // quotes still on, matched no package, and *exited zero*. The build was
      // skipped in silence and vitest then failed on a missing `dist/`, on
      // Windows only, on every branch at once.
      for (const [name, script] of Object.entries(rootPkg.scripts)) {
        expect(script, `the "${name}" script`).not.toContain("'");
      }
    });

    it('should name every package it has to build', () => {
      // read off the workspace rather than repeated here: a third package under
      // `packages/` must join the build or fail this test. It cannot go missing
      // quietly, which is what a glob allows -- turbo exits 0 when a *name
      // glob* matches nothing, and only an exact name that does not resolve
      // fails loudly. That is why these are spelled out.
      const packages = readdirSync(resolve(root, '..'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map(
          (entry) =>
            (
              JSON.parse(
                readFileSync(resolve(root, '..', entry.name, 'package.json'), 'utf-8')
              ) as { name: string }
            ).name
        );

      expect(packages.length).toBeGreaterThan(1);

      for (const script of filtered) {
        for (const name of packages) {
          expect(rootPkg.scripts[script], `the "${script}" script`).toContain(`--filter=${name}`);
        }
      }
    });

    it('should name every example that has a build', () => {
      // `examples.test.ts` spawns an example's built `bin`, so a build the
      // filter skipped is a bundle of whatever the source used to be. Spelled
      // out for the reason the packages are: a glob that matches nothing exits
      // 0. An example with no `build` script is a `ui`-tag one that Node runs
      // as it is, and naming it would build nothing
      const examples = resolve(root, '../../examples');
      const building = readdirSync(examples, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => resolve(examples, entry.name, 'package.json'))
        .filter((path) => existsSync(path))
        .map(
          (path) =>
            JSON.parse(readFileSync(path, 'utf-8')) as {
              name: string;
              scripts?: Record<string, string>;
            }
        )
        .filter((manifest) => manifest.scripts?.build !== undefined)
        .map((manifest) => manifest.name);

      expect(building.length).toBeGreaterThan(0);

      for (const script of filtered) {
        for (const name of building) {
          expect(rootPkg.scripts[script], `the "${script}" script`).toContain(`--filter=${name}`);
        }
      }
    });

    it('should build before it tests, and stop if the build fails', () => {
      for (const script of filtered) {
        expect(rootPkg.scripts[script]).toMatch(/^turbo run build .*&& vitest/);
      }
    });
  });

  /**
   * Whether anything type-checks a package's build config (SIG-958).
   *
   * `tsdown.config.ts` was in no tsconfig's `include`, so `pnpm check` never
   * read it: a type error in a config, and the `@ts-expect-error` SIG-940 put on
   * its one `.ts` import, were both unchecked -- the directive would have gone on
   * silently after the error it expects went away. Every config is in its
   * package's `tsconfig.json` now, which is the file the `type-check` script runs
   * and the file that task hashes, so an edit to one re-runs the check.
   *
   * Read off `packages/` for the reason `the root build filter` is: a sixth
   * package with a config joins this check or fails it. The tsconfig is read as
   * text, because it is JSONC and a comment in it is legal.
   */
  describe('the build configs', () => {
    const packagesDir = resolve(root, '..');
    const configured = readdirSync(packagesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => resolve(packagesDir, entry.name))
      .filter((dir) => existsSync(join(dir, 'tsdown.config.ts')));

    it('should find the packages that have one, which is not none', () => {
      // otherwise the loop below is a loop over nothing and passes
      expect(configured.map((dir) => basename(dir)).toSorted()).toStrictEqual([
        'config-xml',
        'config-yaml',
        'create-sigil',
        'highlight-tree-sitter',
        'mcp',
        'pty',
        'screenshot',
        'sigil',
      ]);
    });

    it('should type-check every tsdown config with its package', () => {
      for (const dir of configured) {
        const tsconfig = readFileSync(join(dir, 'tsconfig.json'), 'utf-8');

        expect(tsconfig, basename(dir)).toMatch(/"include"\s*:\s*\[[^\]]*"\.\/tsdown\.config\.ts"/);
      }
    });

    it('should hash the config and the tsconfig into the type-check', () => {
      const turbo = JSON.parse(readFileSync(resolve(root, '../../turbo.json'), 'utf-8')) as {
        tasks: Record<string, { inputs?: string[] }>;
      };

      expect(turbo.tasks['type-check']?.inputs).toStrictEqual(
        expect.arrayContaining(['tsdown.config.ts', 'tsconfig*.json'])
      );
    });
  });

  /**
   * What `turbo run build` actually hashes, read off turbo rather than inferred
   * from `turbo.json`.
   *
   * `inputs` on the root `build` task names `src/**`, `scripts/**` and the
   * configs and no `test/**`, and it is exhaustive -- `inputs` replaces turbo's
   * default rather than adding to it, which the dry-run's resolved file list
   * confirms. The build hash moved on a test edit anyway, because the task's own
   * file list is only half of a task hash: turbo adds a *global* hash to every
   * task, and `inputs` narrows nothing about that. A `workspace:` dependency in
   * the **root** manifest makes that package a root internal dependency, and
   * turbo folds every file of it -- tests, README, docs, untracked scratch files
   * -- into `globalCacheInputs.hashOfInternalDependencies`. The root declared both
   * published packages, so appending one comment to
   * `packages/cli/test/output-forms.test.ts` moved `@ttylabs/cli#build`,
   * `@ttylabs/sigil#build` *and* `website#build` together, on turbo 2.11.4 --
   * which is why a `packages/cli/test/` edit rebuilt a package that does not
   * depend on `@ttylabs/cli` at all. `demos/` declares the dependency now, so
   * the root declares none and the global hash carries no package contents.
   *
   * Turbo's own report is what is asserted rather than the manifest alone,
   * because the manifest is the cause and this is the effect: turbo already has
   * two ways to put a file in the global hash -- `globalDependencies` and this
   * one -- and a check that only reads `package.json` would go on passing
   * through a third.
   */
  describe('the build hash', () => {
    const published = [
      '@ttylabs/sigil#build',
      '@ttylabs/cli#build',
      '@ttylabs/config-xml#build',
      '@ttylabs/config-yaml#build',
      '@ttylabs/create-sigil#build',
      '@ttylabs/highlight-tree-sitter#build',
      '@ttylabs/mcp#build',
      '@ttylabs/pty#build',
      '@ttylabs/screenshot#build',
    ];

    /**
     * What each package's build command reads that is not under `src/**`,
     * written out rather than derived from the command.
     *
     * This is the half the global hash was hiding. `@ttylabs/cli`'s build is
     * `node src/sigil.ts build`, which reads `sigil.json` for `external` and
     * `sourcemap` -- and that file was in no input list, so it rode into the
     * hash only as one more file of a root internal dependency. Take that away
     * and one cache key names two different bundles: flipping `sourcemap` left
     * `@ttylabs/cli#build` where it was, a forced build at that hash wrote ten
     * `.map` files where there had been none, and restoring from the cache
     * afterwards handed back sourcemaps for a config that says no.
     *
     * So a file a build reads and the hash does not name is a stale `dist/`
     * nobody can see, which is the `registry/**` incident in its other form --
     * and the list is spelled out for the reason the toolchain's dependencies
     * are: adding one is then an edit somebody makes on purpose.
     */
    const reads: Record<string, string[]> = {
      // What `tsc` compiles is not in this row: `should hash every file that
      // @ttylabs/cli's build compiles` asks the compiler (SIG-1146), so the files outside the
      // package that its tests import -- `../sigil/test/bun-pty.ts` (SIG-865), `executable.ts`
      // (SIG-1046), `markdown-reader.ts` (SIG-1111), `refused-removal.ts` (SIG-1160), `tar.ts`
      // (SIG-1083) and the declaration
      // `../sigil/scripts/terminal-probe.d.mts` a `.mjs` import brings in -- are found rather
      // than named, and a hand-kept entry for one could only be a second list. What the
      // compiler does not list is what the build reads besides: the manifest, the toolchain's
      // own config, and the tsconfig itself -- and since SIG-1152 the second half of the build
      // script, `scripts/build-launcher.mjs`, which hands rolldown `tsconfig.build.json`
      '@ttylabs/cli#build': [
        'package.json',
        'scripts/build-launcher.mjs',
        'sigil.json',
        'tsconfig.build.json',
        'tsconfig.json',
      ],
      // `tsdown` over `tsconfig.build.json`, and nothing else: no generator, no
      // registry, and no test read -- which is `@ttylabs/sigil`'s shape with
      // the generator taken out rather than `@ttylabs/cli`'s
      '@ttylabs/config-xml#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      // the same shape, for the same reason: `tsdown` over
      // `tsconfig.build.json` and nothing else
      '@ttylabs/config-yaml#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      // the same shape again: `tsdown` over `tsconfig.build.json`. The grammars and
      // their queries are `tree-sitter-wasm`'s and are read at run time out of
      // `node_modules`, never by the build
      // the same shape again, and the toolchain it runs is resolved at run time
      '@ttylabs/create-sigil#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      '@ttylabs/highlight-tree-sitter#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      // the same shape, for the same reason: `tsdown` over
      // `tsconfig.build.json` and nothing else
      '@ttylabs/mcp#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      // the same shape, for the same reason: `tsdown` over `tsconfig.build.json`.
      // node-pty is an import the build leaves alone, not a file it reads
      '@ttylabs/pty#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      // the same shape again: `tsdown` over `tsconfig.build.json`. The fonts
      // under `fonts/` are read at run time from beside `dist/` and never by
      // the build, so they are not a build input and a font edit rebuilds
      // nothing -- which is right, since the bundle does not change
      '@ttylabs/screenshot#build': [
        'package.json',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
      '@ttylabs/sigil#build': [
        'package.json',
        'scripts/generate-registry.mjs',
        'tsconfig.build.json',
        'tsconfig.json',
        'tsdown.config.ts',
      ],
    };

    interface DryRun {
      globalCacheInputs: { hashOfInternalDependencies?: string };
      tasks: {
        command: string;
        dependencies: string[];
        directory: string;
        inputs: Record<string, string>;
        resolvedTaskDefinition: { inputs: string[]; outputs: string[] };
        taskId: string;
      }[];
    }

    const answers = new Map<string, DryRun | Error>();

    /**
     * Asked once and memoised, failure included, rather than at collection
     * time: turbo failing to run is then a handful of failed tests with the
     * reason in each instead of a whole file that would not load, and it is one
     * spawn either way. Every test below but the manifest one goes through here,
     * so a broken turbo fails most of them. It is asked once per command --
     * `build` by default, `type-check` for the tests that read that task.
     *
     * The binary is run as `node <turbo/bin/turbo>` rather than through
     * `node_modules/.bin`, because that file is a plain Node script behind a
     * shebang and a shebang is not how anything starts on Windows -- the same
     * rule the type check already follows for `bin/tsc`. Its stdout is the JSON
     * and nothing else; turbo's first-run telemetry notice goes to stderr.
     */
    function dryRun(command = 'build'): DryRun {
      let answer = answers.get(command);
      if (!answer) {
        const repo = resolve(root, '../..');
        const result = spawnSync(
          process.execPath,
          [resolve(repo, 'node_modules/turbo/bin/turbo'), 'run', command, '--dry-run=json'],
          { cwd: repo, encoding: 'utf-8' }
        );
        answer =
          result.status === 0
            ? (JSON.parse(result.stdout) as DryRun)
            : new Error(`turbo --dry-run failed: ${result.stderr || result.stdout}`);
        answers.set(command, answer);
      }
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    }

    function task(taskId: string, command = 'build') {
      const dry = dryRun(command);
      const found = dry.tasks.find((entry) => entry.taskId === taskId);
      if (!found) {
        throw new Error(
          `turbo reported no ${taskId}; it reported ${dry.tasks.map((t) => t.taskId).join(', ')}`
        );
      }
      return found;
    }

    /** The files a task hashes, forward-slashed. */
    function hashed(taskId: string, command = 'build'): string[] {
      return Object.keys(task(taskId, command).inputs).map((path) => path.replaceAll('\\', '/'));
    }

    it('should report the tasks and the field this suite means to check', () => {
      // a taskId that stopped resolving would pass the rest of this block by
      // checking nothing, which is the failure mode a list of names has. At
      // least what the `reads` row names and one source file: a fixed count was
      // a proxy for that, and `@ttylabs/mcp` is a package small enough to fall
      // under it while resolving perfectly well
      for (const taskId of published) {
        expect(hashed(taskId).length, taskId).toBeGreaterThan(reads[taskId]?.length ?? 0);
      }

      // and the `reads` table is the only oracle the assertion below has, so a
      // package quietly dropping out of it passes by checking nothing too
      expect(Object.keys(reads).sort()).toStrictEqual([...published].sort());

      // the field below is asked about by name, so a turbo that renamed or
      // dropped it would read as `undefined`, compare equal to the empty string,
      // and pass forever. Presence is the half that cannot be inferred from the
      // value: turbo 2.11.4 reports the key with `""` in it rather than omitting
      // it when the root package has no internal dependency
      expect(
        Object.hasOwn(dryRun().globalCacheInputs, 'hashOfInternalDependencies'),
        'turbo no longer reports hashOfInternalDependencies; the assertion below is vacuous'
      ).toBe(true);
    });

    it('should fold no package contents into the global hash', () => {
      // turbo 2.11.4 writes `""` when the root package has no internal
      // dependency; an absent field would say the same thing
      expect(dryRun().globalCacheInputs.hashOfInternalDependencies ?? '').toBe('');
    });

    it('should keep the root manifest free of workspace dependencies', () => {
      // the cause, named separately so that the failure says what to do rather
      // than only that a hash moved. A consumer at the repository root --
      // `demos/`, which imports `@ttylabs/sigil` by name -- declares it in its
      // own manifest as a workspace member instead
      const manifest = JSON.parse(readFileSync(resolve(root, '../../package.json'), 'utf-8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const linked = [
        ...Object.entries(manifest.dependencies ?? {}),
        ...Object.entries(manifest.devDependencies ?? {}),
      ]
        .filter(([, spec]) => spec.startsWith('workspace:'))
        .map(([name]) => name);

      expect(linked).toStrictEqual([]);
    });

    it("should hash no test file into @ttylabs/sigil's build", () => {
      // its build is `tsdown -c tsdown.config.ts` over `tsconfig.build.json`,
      // whose `include` is `./src`, and then a generator that reads
      // `src/components/`. Nothing in it opens a test file, which a tracer over
      // `fs.readFileSync` confirms, so a test edit there is a cache hit
      const tests = hashed('@ttylabs/sigil#build').filter((path) => path.startsWith('test/'));
      expect(tests).toStrictEqual([]);
    });

    it("should hash the tests into @ttylabs/cli's build, because its build reads them", () => {
      // and this one is the opposite, which took a second review round to see.
      // `@ttylabs/cli`'s build is `node src/sigil.ts build` -- the toolchain
      // building itself -- and `sigil build` type-checks the app with the app's
      // own `tsconfig.json`, deliberately, so that a build agrees with what CI
      // runs. That config's `include` is `./src`, `./test` and
      // `./vitest.config.ts`. So a type error in a *test* fails this package's
      // real build, and while `test/**` was out of the hash turbo answered
      // `FULL TURBO` and exited 0 over a `node src/sigil.ts build` that exited
      // 1 -- a build reported successful that cannot succeed.
      //
      // Nothing can make that untrue while the gate is the app's own `tsc`, so
      // `packages/cli/turbo.json` says so rather than the hash pretending
      // otherwise. It costs `@ttylabs/cli` a rebuild per test edit and leaves
      // `@ttylabs/sigil` and the website hits, which is exactly what each one
      // reads.
      const inputs = hashed('@ttylabs/cli#build');
      expect(inputs.filter((path) => path.startsWith('test/')).length).toBeGreaterThan(20);
      expect(inputs).toContain('vitest.config.ts');
    });

    it('should hash every file a build command reads', () => {
      for (const [taskId, files] of Object.entries(reads)) {
        const inputs = hashed(taskId);
        for (const file of files) {
          expect(inputs, `${taskId} does not hash ${file}, which its build reads`).toContain(file);
        }
      }
    });

    it('should move the hash of a build over a `--features` flag, which is no file (SIG-1367)', () => {
      // `sigil build --features` settles a feature for one build, so two builds that differ by it are
      // two bundles. A flag is not a file and `inputs` cannot name it; it reaches the hash through the
      // arguments turbo passes to the task, which is what a CI matrix over features writes
      const repo = resolve(root, '../..');
      const hash = (...extra: string[]) => {
        const result = spawnSync(
          process.execPath,
          [
            resolve(repo, 'node_modules/turbo/bin/turbo'),
            'run',
            'build',
            '--filter=@ttylabs/cli',
            '--dry-run=json',
            ...extra,
          ],
          { cwd: repo, encoding: 'utf-8' }
        );
        expect(result.status, result.stderr).toBe(0);
        return (
          JSON.parse(result.stdout) as { tasks: { hash: string; taskId: string }[] }
        ).tasks.find((entry) => entry.taskId === '@ttylabs/cli#build')!.hash;
      };

      const plain = hash();

      expect(plain).toMatch(/^[0-9a-f]{16}$/);
      expect(hash('--', '--features', 'newDeploy')).not.toBe(plain);
      expect(hash('--', '--features', 'newDeploy')).not.toBe(
        hash('--', '--features', '-newDeploy')
      );
    }, 60_000);

    /**
     * The files `tsc` compiles for one tsconfig, as paths relative to the
     * package it runs in and forward-slashed, read off the compiler with
     * `--listFilesOnly` rather than by following imports (SIG-1146). It is one
     * reader for both tasks whose `tsc` runs over a package's tests -- a
     * `type-check` task and `sigil build`'s own gate, which is `tsc --noEmit -p
     * tsconfig.json` -- so a specifier the guard did not know how to follow
     * cannot leave a file unguarded: `outsideImports()` read `.ts` specifiers
     * and skipped a `.mjs` one, and the `.d.mts` it brings in was guarded only
     * by a hand-kept list.
     *
     * The same list is what every task whose command runs `sigil build` is held
     * to, not only `@ttylabs/cli#build` (SIG-1176). An example's build is that
     * command, and it type-checks with the example's own `tsconfig.json`, so a
     * file the compiler pulls in from outside the directories `include` names
     * is a cache hit the directory check cannot see. Flags do not move that
     * `tsc`. A `[dir]` argument, or any part of the chain that is not a plain
     * `sigil build`, fails the test that reads the command, naming the task,
     * so the task cannot leave the set by growing a flag or a directory change.
     *
     * Less what is not source: a dependency's declarations under
     * `node_modules/`, and another workspace package's own build under `dist/`,
     * which reaches a package through the `exports` map and is what
     * `dependsOn: ["^build"]` is for. The test is on the path relative to the
     * package, so a checkout under a directory called `dist` decides nothing.
     */
    function compiledBy(directory: string, project: string): string[] {
      const tsc = join(
        dirname(createRequire(join(root, 'package.json')).resolve('typescript/package.json')),
        'bin',
        'tsc'
      );
      const listed = spawnSync(process.execPath, [tsc, '--listFilesOnly', '-p', project], {
        cwd: directory,
        encoding: 'utf-8',
        maxBuffer: 64 * 1024 * 1024,
      });
      expect(listed.status, `${directory}: ${listed.stderr || listed.stdout}`).toBe(0);

      return listed.stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((file) => relative(directory, file).replaceAll('\\', '/'))
        .filter((file) => {
          const parts = file.split('/');
          return !parts.includes('node_modules') && !(parts[0] === '..' && parts.includes('dist'));
        });
    }

    it("should hash every file that @ttylabs/cli's build compiles", () => {
      // `sigil build` type-checks the app with the app's own `tsc` over its own
      // `tsconfig.json`, so every file that program holds is read by the build,
      // and one outside the package is an edit a cache hit would not see
      // (SIG-865). Asked of the compiler and not of the import specifiers, which
      // skipped `.mjs` and so never found `terminal-probe.d.mts` (SIG-1146)
      const inputs = hashed('@ttylabs/cli#build');
      const compiled = compiledBy(root, 'tsconfig.json');
      const outside = compiled.filter((file) => file.startsWith('../'));

      expect(compiled.length, 'the build compiles nothing, so this checks nothing').toBeGreaterThan(
        0
      );
      // the shared helpers are outside the package, and a program that lost
      // them would pass the loop below for nothing
      expect(outside.length, 'no file outside the package is compiled').toBeGreaterThan(0);
      for (const file of compiled) {
        expect(inputs, `@ttylabs/cli#build compiles ${file} and does not hash it`).toContain(file);
      }
    }, 120_000);

    /**
     * Whether a build command runs `sigil build`, and what stops this test
     * from knowing which directory that type-checks.
     *
     * An exact `command === 'sigil build'` dropped a script the moment it grew
     * a flag, and the length check below still passed on the ones left
     * (SIG-1176). The chain is split the way `tscProjects()` splits one --
     * `&&`, `||`, `;`, `&`, newline -- and every part of it has to be a plain
     * `sigil build`. A part is that when, after assignments, its program is
     * `sigil` (or a path to that binary) and the subcommand is `build`. A
     * launcher with no flags of its own may stand in front: `pnpm exec`,
     * `pnpm`, `npx`, `bunx` or `yarn`. Anything else in front -- `env` in any
     * spelling, `pnpm -C`, `command`, `echo` -- is a prefix this test cannot
     * read, and the part fails naming what stood there. Flags the type check
     * ignores stay readable: `typeCheck()` is always `{ cwd: app.root }` over
     * the root `tsconfig.json`, so `--out` and `--no-sourcemap` do not move
     * the file list. What does move it is a `[dir]` positional, because that
     * becomes `inspect()`'s cwd.
     *
     * A `cd`, a `rimraf` or a `node` beside the build is the same answer
     * `tscProjects()` gives a part that is not plain `tsc`: the task stays in
     * the set and the test fails naming the command. A list of the ways a
     * script can change directory does not end (`command cd`, `{ cd`, `if`,
     * `env --chdir=sub`), so a part that is not the plain build is refused
     * rather than read. A quote, a redirection or anything else this will not
     * tokenize does too, when it is on the part that invokes the build. A flag
     * the lists below do not name fails the same way, so a new option on
     * `sigil build` is a test edit rather than a directory read as a value.
     * `@scope/sigil` is a package name, not the binary: `pnpm --filter
     * @ttylabs/sigil build` is not this command.
     */
    function sigilBuild(command: string): { runs: boolean; problem?: string } {
      // boolean flags, including the negated twins `--no-clean` declares and
      // the three the parser adds on the root. A valued flag is one whose next
      // token is its value unless that token is itself a declared option.
      const flags = new Set([
        '--help',
        '-h',
        '--version',
        '-v',
        '--quiet',
        '-q',
        '--clean',
        '--no-clean',
        '--shake',
        '--no-shake',
        '--sourcemap',
        '--no-sourcemap',
      ]);
      const valued = new Set(['--bin', '--commands', '--entry', '--external', '--name', '--out']);
      // flagless launchers. A match requires the next token to be the program,
      // so `pnpm` does not swallow `pnpm exec`.
      const launchers = [['pnpm', 'exec'], ['pnpm'], ['npx'], ['bunx'], ['yarn']];
      // a quote, an escape, a substitution, a pipe or a redirect. The split
      // already took `&&`, `||`, `;` and `&`.
      const opaque = /['"\\$`|><(){}]/;
      const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/;

      const nameOf = (token: string): string => {
        const eq = token.indexOf('=');
        return eq === -1 ? token : token.slice(0, eq);
      };
      const known = (token: string): boolean => {
        const name = nameOf(token);
        return flags.has(name) || valued.has(name);
      };
      const program = (token: string): boolean =>
        token === 'sigil' || (token.endsWith('/sigil') && !token.includes('@'));

      let runs = false;
      let problem: string | undefined;
      // parts that are not a plain build. Reported only when this command also
      // runs sigil build: a `cd` beside `tsdown` is that package's own business.
      const beside: string[] = [];
      const note = (message: string): void => {
        problem ??= message;
      };

      for (const raw of command.split(/&&|\|\||[;&\n]/)) {
        const part = raw.trim();
        if (part === '') {
          continue;
        }
        const tokens = part.split(/\s+/);
        if (opaque.test(part)) {
          if (tokens.some((token) => program(token)) && tokens.includes('build')) {
            runs = true;
            note(`${part} is not a plain sigil build`);
          } else {
            beside.push(part);
          }
          continue;
        }

        let wordAt = 0;
        while (wordAt < tokens.length && assignment.test(tokens[wordAt] ?? '')) {
          wordAt++;
        }
        let programAt = -1;
        if (program(tokens[wordAt] ?? '')) {
          programAt = wordAt;
        } else {
          const matched = launchers.find(
            (words) =>
              words.every((word, index) => tokens[wordAt + index] === word) &&
              program(tokens[wordAt + words.length] ?? '')
          );
          if (matched !== undefined) {
            programAt = wordAt + matched.length;
          }
        }
        if (programAt === -1) {
          const head = tokens.slice(wordAt);
          const sigilAt = head.findIndex((token) => program(token));
          if (sigilAt > 0 && head.includes('build')) {
            runs = true;
            const through = head.slice(0, sigilAt).join(' ');
            note(`${part} runs sigil build through ${through}, which this test cannot read`);
          } else {
            beside.push(part);
          }
          continue;
        }

        let cursor = programAt + 1;
        while (cursor < tokens.length && flags.has(nameOf(tokens[cursor] ?? ''))) {
          cursor++;
        }
        if (tokens[cursor] !== 'build') {
          if (cursor < tokens.length && (tokens[cursor] ?? '').startsWith('-')) {
            runs = true;
            note(`${tokens[cursor]} between sigil and build, which this test cannot read`);
          } else {
            beside.push(part);
          }
          continue;
        }
        runs = true;

        for (let i = cursor + 1; i < tokens.length; i++) {
          const token = tokens[i] ?? '';
          if (token === '--') {
            const dir = tokens[i + 1];
            if (dir !== undefined) {
              note(`${part} builds ${dir} rather than the task directory`);
            }
            break;
          }
          if (token.startsWith('-')) {
            const name = nameOf(token);
            if (flags.has(name)) {
              continue;
            }
            if (valued.has(name)) {
              if (!token.includes('=')) {
                const next = tokens[i + 1];
                if (next !== undefined && next !== '--' && !known(next)) {
                  i++;
                }
              }
              continue;
            }
            note(`${part} has ${name}, which this test cannot read`);
            break;
          }
          note(`${part} builds ${token} rather than the task directory`);
          break;
        }
      }

      if (runs) {
        for (const part of beside) {
          note(`${part} is not a plain sigil build`);
        }
      }
      if (!runs) {
        return { runs };
      }
      return problem === undefined ? { runs } : { runs, problem };
    }

    it("should say so when a sigil build command is not the task's own directory", () => {
      // flags, a flagless launcher and an assignment still type-check the task
      // directory. A reader that went back to an exact `sigil build` would
      // report these as not running it, which is the drop the length check
      // cannot see
      for (const command of [
        'sigil build',
        'sigil build --sourcemap',
        'sigil build --no-sourcemap',
        'sigil build --out build',
        'sigil build --out=build',
        'sigil build --external a --external b',
        'sigil build --bin ./dev.ts --entry src/index.ts --name app',
        'sigil --quiet build --no-clean --shake',
        'pnpm exec sigil build',
        'pnpm sigil build',
        'npx sigil build',
        'bunx sigil build',
        'yarn sigil build',
        './node_modules/.bin/sigil build --commands ./commands',
        'FOO=bar sigil build',
        'FOO=bar pnpm exec sigil build',
        'sigil build && sigil build --sourcemap',
        'sigil build --',
        'sigil build --out --sourcemap',
      ]) {
        expect(sigilBuild(command), command).toEqual({ runs: true });
      }

      expect(sigilBuild('sigil build ../other').problem).toMatch(/task directory/);
      expect(sigilBuild('sigil build .').problem).toMatch(/task directory/);
      expect(sigilBuild('sigil build --out build app').problem).toMatch(/task directory/);
      expect(sigilBuild('sigil build -- app').problem).toMatch(/task directory/);
      expect(sigilBuild('sigil build --sourcemap ../other').runs).toBe(true);

      // a part that is not itself sigil build stays in the set and fails by
      // name. That is how a `cd` behind `command` or `{` is caught without a
      // list of directory spellings
      for (const command of [
        'cd sub && sigil build',
        'sigil build && cd sub',
        'cd sub && sigil build --sourcemap',
        'pushd sub && sigil build',
        'popd && sigil build',
        'FOO=bar cd sub && sigil build',
        'env cd sub && sigil build',
        'command cd sub && sigil build',
        'builtin cd sub && sigil build',
        '{ cd sub; sigil build; }',
        'rimraf dist && sigil build',
        'sigil build && node scripts/x.mjs',
        'sigil check && sigil build',
        'sigil build && sigil package',
      ]) {
        const read = sigilBuild(command);
        expect(read.runs, command).toBe(true);
        expect(read.problem, command).toMatch(/not a plain sigil build/);
      }

      // tokens in front of the program, including the attached spellings of
      // `env -C` / `--chdir` and a launcher's own directory flag
      for (const command of [
        'env -C sub sigil build',
        'env --chdir sub sigil build',
        'env --chdir=sub sigil build',
        'env -Csub sigil build',
        'pnpm -C ../other exec sigil build',
        'pnpm --dir ../other exec sigil build',
        'pnpm --filter @ttylabs/example-hello exec sigil build',
        'npm --prefix ../other exec sigil build',
        'yarn --cwd ../other sigil build',
        'if cd sub; then sigil build; fi',
        'echo sigil build',
        'pnpm --filter sigil build',
        'cross-env A=1 sigil build',
        'time sigil build',
        '! sigil build',
      ]) {
        const read = sigilBuild(command);
        expect(read.runs, command).toBe(true);
        expect(read.problem, command).toMatch(/cannot read/);
      }

      expect(sigilBuild('sigil build > /dev/null').problem).toMatch(/not a plain sigil build/);
      expect(sigilBuild('sigil build --name "my app"').problem).toMatch(/not a plain sigil build/);
      expect(sigilBuild('sigil build --mystery dir').problem).toMatch(/cannot read/);
      expect(sigilBuild('sigil --mystery build').problem).toMatch(/cannot read/);

      // not this command, so the tasks that build another way stay on their
      // own tests. `@scope/sigil` is the package, and `sigil.ts` is a file
      expect(sigilBuild('node src/sigil.ts build').runs).toBe(false);
      expect(sigilBuild('rimraf dist && tsdown').runs).toBe(false);
      expect(sigilBuild('cd sub && rimraf dist').runs).toBe(false);
      expect(sigilBuild('pnpm --filter @ttylabs/sigil build').runs).toBe(false);
      expect(sigilBuild('(cd sub && sigil build)').runs).toBe(false);
      expect(sigilBuild('<NONEXISTENT>').runs).toBe(false);
      expect(sigilBuild('').runs).toBe(false);
    });

    it('should hash every file that a sigil build compiles', () => {
      // `should hash every file that @ttylabs/cli's build compiles` asks
      // `@ttylabs/cli#build`, whose command is `node src/sigil.ts build`.
      // Every example is `sigil build`, which
      // type-checks with that example's own `tsconfig.json`, and none of
      // those tasks was asked (SIG-1176). A file `tsc --listFilesOnly` names
      // is a file the build reads, and one the hash leaves out is a type
      // error a cache hit reports as a success. The command is the script as
      // written. The length check fails when nothing runs `sigil build`.
      // Every example that has a build script has to be in that set, so one
      // script that stops matching -- a flag, a directory, a part that is not a
      // plain sigil build -- fails here by name while the others would still
      // satisfy the length check.
      const tasks = dryRun()
        .tasks.filter((entry) => entry.taskId.endsWith('#build'))
        .map((entry) => ({ ...entry, read: sigilBuild(entry.command) }));
      const built = tasks.filter((entry) => entry.read.runs);
      const examples = tasks.filter(
        (entry) => entry.taskId.startsWith('@ttylabs/example-') && entry.command !== '<NONEXISTENT>'
      );

      expect(built.length, 'no sigil build to check').toBeGreaterThan(0);
      expect(examples.length, 'no example build to check').toBeGreaterThan(0);
      for (const entry of examples) {
        expect(
          built.some((item) => item.taskId === entry.taskId),
          `${entry.taskId} runs \`${entry.command}\` and is not checked`
        ).toBe(true);
      }

      for (const entry of built) {
        expect(
          entry.read.problem,
          `${entry.taskId} runs \`${entry.command}\`, which this test cannot list the files of: ${entry.read.problem}`
        ).toBeUndefined();

        const directory = resolve(root, '../..', entry.directory);
        const inputs = new Set(hashed(entry.taskId));
        const compiled = compiledBy(directory, 'tsconfig.json');

        // a task whose tsconfig compiles nothing would pass the loop below
        // for nothing
        expect(
          compiled.length,
          `${entry.taskId} compiles nothing, so this checks nothing`
        ).toBeGreaterThan(0);
        for (const file of compiled) {
          expect(inputs, `${entry.taskId} compiles ${file} and does not hash it`).toContain(file);
        }
      }
    }, 120_000);

    /**
     * The `type-check` tasks that have a script: turbo lists a task for every
     * workspace member and gives the ones with no `type-check` script a command of
     * `<NONEXISTENT>`, which hashes nothing and compiles nothing -- `demos` and
     * `examples/system-monitor` today (the website had none until SIG-1290) -- and
     * those are the only ones left out. A script that is not a plain `tsc` is kept, so that the test below
     * can say it cannot list its files (SIG-1074) rather than not ask.
     */
    function typeChecked(): { taskId: string; directory: string; command: string }[] {
      return dryRun('type-check')
        .tasks.filter((entry) => entry.taskId.endsWith('#type-check'))
        .filter((entry) => entry.command !== '<NONEXISTENT>')
        .map((entry) => ({
          taskId: entry.taskId,
          directory: resolve(root, '../..', entry.directory),
          command: entry.command,
        }));
    }

    /**
     * The tsconfig each `tsc` in a `type-check` command compiles, or what stops
     * them being read. `tsc --noEmit` reads `tsconfig.json`; `tsc -p <file>` (or
     * `--project`) reads that one, and each command in a `&&`, `||`, `;`, `&` or
     * newline chain is read alone. Anything that has no file list to ask for is
     * reported rather than skipped (SIG-1074): `tsc -b`, because `--listFilesOnly`
     * may not be used with `--build` (measured on TypeScript 7.0.2: TS5094) and the
     * files are the references' as well, so there is no cheap list to read; and any
     * part of the chain that is not plain `tsc` -- another checker, a `cd`, a script
     * that runs one -- whose program this test cannot reproduce. Flags are matched
     * case-insensitively with one or two dashes, since `tsc` accepts `-B`, `--b`
     * and `-project` as well. Only the first `-p` of a part is read.
     */
    function tscProjects(command: string): { projects: string[]; problem?: string } {
      const projects: string[] = [];
      for (const raw of command.split(/&&|\|\||[;&\n]/)) {
        const part = raw.trim();
        if (part === '') {
          continue;
        }
        if (!/(?:^|[\s/])tsc(?:\s|$)/.test(part)) {
          return { projects, problem: `${part} is not plain tsc` };
        }
        if (/\s--?(?:b|build)(?:\s|$)/i.test(part)) {
          return { projects, problem: `${part} is tsc in build mode` };
        }
        projects.push(/\s--?(?:p|project)(?:\s+|=)(\S+)/i.exec(part)?.[1] ?? 'tsconfig.json');
      }
      return projects.length > 0 ? { projects } : { projects, problem: 'it runs no tsc' };
    }

    /**
     * What a task of the same package writes for `taskId` to compile, as
     * patterns relative to the package: the `outputs` of every task it depends
     * on in its own package (`website#typegen`, SIG-1290). Those files are
     * generated and gitignored, so no `inputs` entry can name them -- what
     * decides them is the producing task's own hash, which the task's hash
     * includes through `dependsOn`. A `^build` dependency is another
     * package's and is not read: its output is what `compiledBy()` already
     * leaves out.
     */
    function generatedFor(taskId: string): string[] {
      const own = taskId.slice(0, taskId.indexOf('#'));
      return task(taskId, 'type-check')
        .dependencies.filter((dependency) => dependency.startsWith(`${own}#`))
        .flatMap((dependency) => task(dependency, 'type-check').resolvedTaskDefinition.outputs)
        .filter((pattern) => !pattern.startsWith('!'));
    }

    /** `dir/**` is everything under `dir`, and any other pattern is one file. */
    function isGenerated(file: string, patterns: string[]): boolean {
      return patterns.some((pattern) =>
        pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern
      );
    }

    it('should say so when a type-check command has no file list to ask for', () => {
      // a package that moved to `tsc -b` or to another checker dropped out of
      // the check below without a word, because the filter that picked the
      // tasks looked for `tsc` and the loop read whatever it found (SIG-1074)
      expect(tscProjects('tsc --noEmit').problem).toBeUndefined();
      expect(tscProjects('tsc --noEmit').projects).toStrictEqual(['tsconfig.json']);
      expect(tscProjects('tsc --noEmit && tsc -p tsconfig.jsx.json').projects).toStrictEqual([
        'tsconfig.json',
        'tsconfig.jsx.json',
      ]);
      expect(tscProjects('tsc --project=a.json').projects).toStrictEqual(['a.json']);
      expect(tscProjects('tsc -p a.json ; tsc --project b.json').projects).toStrictEqual([
        'a.json',
        'b.json',
      ]);
      expect(tscProjects('tsc -p a.json || tsc -P b.json').projects).toStrictEqual([
        'a.json',
        'b.json',
      ]);
      expect(tscProjects('pnpm exec tsc --noEmit').projects).toStrictEqual(['tsconfig.json']);
      expect(tscProjects('./node_modules/.bin/tsc -b').problem).toMatch(/build mode/);
      expect(tscProjects('pnpm exec tsc -b').problem).toMatch(/build mode/);
      for (const spelling of ['-b', '-B', '--b', '--build', '-build', '--BUILD']) {
        expect(tscProjects(`tsc ${spelling}`).problem, spelling).toMatch(/build mode/);
      }
      expect(tscProjects('tsc -b').problem).toMatch(/build mode/);
      expect(tscProjects('tsc --build --noEmit').problem).toMatch(/build mode/);
      expect(tscProjects('tsc --noEmit && tsc -b tsconfig.jsx.json').problem).toMatch(/build mode/);
      expect(tscProjects('vue-tsc --noEmit').problem).toMatch(/not plain tsc/);
      expect(tscProjects('tsc --noEmit && vue-tsc').problem).toMatch(/not plain tsc/);
      expect(tscProjects('node scripts/check.mjs').problem).toMatch(/not plain tsc/);
      // a second checker whose name has no `tsc` in it, and a chain that
      // changes directory, are as unreadable as a lone one
      for (const command of [
        'tsc --noEmit && tsgo -b',
        'tsc --noEmit && pnpm run type-check:jsx',
        'tsc --noEmit && svelte-check',
        'tsc --noEmit & node check.mjs',
        'cd sub && tsc --noEmit',
      ]) {
        expect(tscProjects(command).problem, command).toMatch(/not plain tsc/);
      }
      expect(tscProjects('').problem).toMatch(/no tsc/);
    });

    it('should be able to list the files of every type-check script', () => {
      // the tasks the test below reads. A `type-check` that is `tsc -b` or not
      // `tsc` at all fails here by name, where it used to be filtered out
      const tasks = typeChecked();

      expect(tasks.length, 'no type-check task to check').toBeGreaterThan(10);
      for (const { taskId, command } of tasks) {
        const { problem } = tscProjects(command);
        expect(
          problem,
          `${taskId} runs \`${command}\`, which this test cannot list the files of: ${problem}`
        ).toBeUndefined();
      }
    });

    it('should let no type-check override drop a root type-check input', () => {
      // `inputs` replaces rather than extends, so a package that overrides the
      // task -- `packages/cli/turbo.json` to add the shared helpers (SIG-1062), an
      // example's to add `scripts/**` (SIG-1064) -- repeats the root's list, and a
      // root entry added later would be missing from every package that
      // overrode it. That is the drift `should let no package override drop a
      // root build input` guards for `build`, asked here of every task with a
      // `type-check` script and of its resolved definition, so the next override is covered
      // without anybody remembering to list it
      const rootConfig = JSON.parse(readFileSync(resolve(root, '../../turbo.json'), 'utf-8')) as {
        tasks: { 'type-check': { inputs: string[] } };
      };
      const tasks = typeChecked();

      expect(rootConfig.tasks['type-check'].inputs.length).toBeGreaterThan(3);
      expect(tasks.length, 'no type-check task to check').toBeGreaterThan(10);
      for (const { taskId } of tasks) {
        const resolved = task(taskId, 'type-check').resolvedTaskDefinition.inputs;
        for (const pattern of rootConfig.tasks['type-check'].inputs) {
          expect(resolved, `${taskId} drops the root input ${pattern}`).toContain(pattern);
        }
      }
    });

    it('should hash every file that a type-check task compiles', () => {
      // read off the compiler rather than a list kept by hand (SIG-1064): the
      // files `tsc --listFilesOnly` names for each tsconfig the task's command
      // runs, through `compiledBy()`. `include` is what decides the files, so a
      // directory an example's tsconfig names and its override does not
      // (`scripts/` in `examples/editor` and `examples/log-browser`) is a type
      // error that comes back as a cache hit. This is also what guards the files
      // outside `packages/cli` that its tests import (SIG-1062), which a reader
      // of the import specifiers did for `.ts` only (SIG-1146)
      const tasks = typeChecked();
      expect(tasks.length, 'no type-check task to check').toBeGreaterThan(10);

      for (const { taskId, directory, command } of tasks) {
        const inputs = new Set(hashed(taskId, 'type-check'));
        const { projects: configs, problem } = tscProjects(command);
        expect(problem, `${taskId}: ${command}`).toBeUndefined();
        const generated = generatedFor(taskId);

        for (const project of configs) {
          const compiled = compiledBy(directory, project);

          // a program with no source file of the package's own would pass the
          // loop below for nothing
          expect(compiled.length, `${taskId}: ${project} compiles nothing`).toBeGreaterThan(0);
          for (const file of compiled) {
            if (isGenerated(file, generated)) {
              continue;
            }
            expect(inputs, `${taskId} compiles ${file} and does not hash it`).toContain(file);
          }
        }
      }
    }, 120_000);

    it('should let no package override drop a root build input', () => {
      // `inputs` replaces rather than extends -- the rule this whole block is
      // about -- so `packages/cli/turbo.json` has to repeat the root's list to
      // add `test/**` to it, and a root entry added later would be silently
      // missing from the package that overrode it. That is the one drift this
      // arrangement can produce, so it is the one thing asserted about it. An
      // example whose tests its build type-checks overrides it the same way,
      // so every example build is asked too
      const rootConfig = JSON.parse(readFileSync(resolve(root, '../../turbo.json'), 'utf-8')) as {
        tasks: { build: { inputs: string[] } };
      };
      const examples = dryRun()
        .tasks.map((entry) => entry.taskId)
        .filter((taskId) => taskId.startsWith('@ttylabs/example-') && taskId.endsWith('#build'));

      expect(rootConfig.tasks.build.inputs.length).toBeGreaterThan(3);
      expect(examples.length, 'no example build to check').toBeGreaterThan(0);

      for (const taskId of [...published, ...examples]) {
        const resolved = task(taskId).resolvedTaskDefinition.inputs;
        for (const pattern of rootConfig.tasks.build.inputs) {
          expect(resolved, `${taskId} drops the root input ${pattern}`).toContain(pattern);
        }
      }
    });

    it('should evict old cache entries, from the one cache every worktree shares', () => {
      // turbo keeps every entry until something removes it, and a website build
      // stores about 450 MB of `.next` -- so without a limit the cache grows by
      // that much for every change under `packages/sigil/src`. Both limits are
      // off by default in turbo 2.11. No `cacheDir`, because setting one gives
      // each git worktree a cache of its own, and the limits would then cover
      // each separately rather than the one the main checkout holds
      const rootConfig = JSON.parse(readFileSync(resolve(root, '../../turbo.json'), 'utf-8')) as {
        cacheDir?: string;
        cacheMaxAge?: string;
        cacheMaxSize?: string;
      };

      expect(rootConfig.cacheMaxAge, 'no cacheMaxAge').toMatch(/^[1-9]\d*[smhdw]$/);
      expect(rootConfig.cacheMaxSize, 'no cacheMaxSize').toMatch(/^[1-9][\d.]*(MB|GB|TB)$/i);
      expect(rootConfig.cacheDir, 'a cacheDir stops worktrees sharing one cache').toBeUndefined();
    });

    it('should still capture every directory a build writes', () => {
      // the recorded `registry/**` incident: `@ttylabs/sigil`'s build ends in
      // `node scripts/generate-registry.mjs`, so `registry/` has to be in
      // `outputs` or a cache hit restores `dist/`, replays the generator's own
      // success line, and leaves no `registry/` for `sigil add` to copy. Read
      // off the *resolved* definition rather than `turbo.json`, so that a
      // package overriding the task -- as the website and `packages/cli` both do
      // -- is checked as it will run, and `outputs` is inherited per key rather
      // than repeated in either override
      for (const taskId of published) {
        const outputs = task(taskId).resolvedTaskDefinition.outputs;
        expect(outputs, `${taskId} captures no dist/`).toContain('dist/**');
        expect(outputs, `${taskId} captures no registry/`).toContain('registry/**');
      }
      expect(task('@ttylabs/sigil#build').resolvedTaskDefinition.inputs).toContain('scripts/**');
    });

    it("should hash everything an example's type check reads into its build", () => {
      // `@ttylabs/cli`'s lesson, generalized to every app this repository
      // builds with `sigil build`: the build type-checks with the app's own
      // `tsconfig.json`, so every directory its `include` names is read by the
      // build, and one the hash leaves out is a type error a cache hit
      // reports as a success. An example that includes `test` has to say so in
      // a `turbo.json` of its own, the way `packages/cli/turbo.json` does.
      // Turbo lists a `#build` for every workspace member, and one with no
      // `build` script reports its command as `<NONEXISTENT>` and is skipped:
      // an unbuilt example like the system monitor has no type check to hash
      const examples = resolve(root, '../../examples');
      const built = dryRun().tasks.filter(
        (entry) =>
          entry.taskId.startsWith('@ttylabs/example-') &&
          entry.taskId.endsWith('#build') &&
          entry.command !== '<NONEXISTENT>'
      );

      expect(built.length, 'no example build to check').toBeGreaterThan(0);

      for (const entry of built) {
        const name = entry.taskId.slice('@ttylabs/example-'.length, -'#build'.length);
        const config = JSON.parse(
          readFileSync(resolve(examples, name, 'tsconfig.json'), 'utf-8')
        ) as { include: string[] };
        const inputs = Object.keys(entry.inputs).map((path) => path.replaceAll('\\', '/'));

        for (const included of config.include) {
          const dir = included.replace(/^\.\//, '').replace(/\/$/, '');
          if (!existsSync(resolve(examples, name, dir))) {
            continue;
          }
          expect(
            inputs.some((path) => path === dir || path.startsWith(`${dir}/`)),
            `${entry.taskId} type-checks ${dir}/ and does not hash it`
          ).toBe(true);
        }
      }
    });

    it('should name the checks that keep the build-hash guard from going quiet', () => {
      // a count of the block ("eight assertions", "nine tests", "the other six")
      // is what went stale each time it grew (SIG-1146, SIG-1176). The paragraph
      // names the checks. Each backticked name has to be an `it` title: the
      // line an `it` starts, in that call, or on a following line of it. A
      // comment that quotes one does not count. The modifier's arguments are
      // not parsed, so nested parentheses (`it.skipIf(process.platform ===
      // String('win32'))`, `it.each(...)`) still count, and the title may be
      // in single quotes, double quotes or backticks. Renaming one fails here
      // rather than leaving the paragraph pointing at a test that no longer
      // exists (SIG-1177)
      const agents = readFileSync(resolve(root, '../../AGENTS.md'), 'utf-8');
      const start = agents.indexOf('`the build hash` in `packages/cli/test/cli.test.ts`');
      const end = agents.indexOf('**The local cache evicts');
      // the paragraph wraps mid-name, so the check is on the words, not the lines
      const section = agents.slice(start, end).replaceAll(/\s+/g, ' ');

      expect(start, 'the build-hash paragraph').toBeGreaterThan(-1);
      expect(end, 'the paragraph after it').toBeGreaterThan(start);

      const named = [...section.matchAll(/`(should [^`]+)`/g)].map((match) => match[1]);
      expect(named.length, 'the build-hash paragraph names no checks').toBeGreaterThan(0);

      const suite = readFileSync(fileURLToPath(import.meta.url), 'utf-8');
      // the `(` that introduces the title is on the `it` line; the title itself
      // may be on that line or, after whitespace, on a later one. Not parsing
      // the arguments is what lets `it.each(published.map(({ dir, name }) =>
      // ...))(` and `String('win32')` through. A `//` on that line ends it, so
      // a comment there cannot supply the title
      const quote = '[\'"`]';
      for (const name of named) {
        const titled = new RegExp(
          String.raw`^\s*it\b(?:(?!//)[^\n])*\(\s*` + quote + escapeRegExp(name) + quote,
          'm'
        ).test(suite);
        expect(titled, `the build-hash paragraph names "${name}", which is not a title here`).toBe(
          true
        );
      }

      // "two ways" in this paragraph is a count with none of these nouns. "the
      // other six" puts the count before any noun, so the first pattern misses
      // it and the second is that phrase for any count, not only six. A count
      // may start a sentence (`Nine tests`); number words past twelve, and a
      // count with no noun, are left
      const count = String.raw`\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve`;
      expect(section).not.toMatch(
        new RegExp(String.raw`\b(?:${count}) (?:other )?(?:assertions|tests|checks|cases)\b`, 'i')
      );
      expect(section).not.toMatch(new RegExp(String.raw`\bthe other (?:${count})\b`, 'i'));
      expect(section).not.toMatch(/\bboth published packages\b/);
    });
  });

  describe('the built bin', () => {
    // these read `dist/`, which the root `pnpm test` builds first. Asserting
    // against `src/` instead would be worse than no test: the shebang and the
    // bundling are things only the *build* can get wrong, so a check that
    // never opens the build output cannot fail for the reason it exists.
    const bin = resolve(root, 'dist/sigil.mjs');

    function built(): string {
      if (!existsSync(bin)) {
        throw new Error(
          `${bin} is missing -- run \`pnpm build\` before these tests, or the root ` +
            `build filter matched no packages (see "the root build filter" below)`
        );
      }
      return readFileSync(bin, 'utf-8');
    }

    it('should lead with a shebang', () => {
      // without it the published bin is not executable by a shell, and nothing
      // else in the build would notice
      expect(built().startsWith('#!/usr/bin/env node')).toBe(true);
    });

    // NTFS has no execute bit and npm does not rely on one there -- it writes
    // a `.cmd` shim instead -- so the question only means something on POSIX
    it.skipIf(process.platform === 'win32')('should be executable', () => {
      // npm preserves the mode it was packed with, so a bin that lost its
      // executable bit here is a bin nobody can run after installing
      expect(statSync(bin).mode & 0o111).not.toBe(0);
    });

    it('should leave the runtime as an import rather than inlining it', () => {
      // `sigil` is a real dependency, and inlining it would ship a second copy
      // of the framework to anyone who also depends on it directly. The import
      // lands in whichever chunk tsdown puts the entry's code in, so this asks
      // the build as a whole rather than guessing at a file
      const chunks = readdirSync(dirname(bin))
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => readFileSync(resolve(dirname(bin), name), 'utf-8'));

      expect(chunks.some((chunk) => /from\s*["']@ttylabs\/sigil["']/.test(chunk))).toBe(true);
    });

    it('should inline magic-string, which is why it is only a devDependency', () => {
      // the other half of `should not make an install download what the bundle
      // already inlined`: a chunk that imported it by name would be a bin that
      // dies on `ERR_MODULE_NOT_FOUND` for anyone who installed the toolchain
      // without its devDependencies, which is everyone
      const dist = dirname(bin);
      const chunks = readdirSync(dist, { encoding: 'utf8', recursive: true })
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => readFileSync(resolve(dist, name), 'utf-8'));

      // backticks as well as quotes: rolldown's minifier writes a dynamic
      // import's specifier as a template literal -- ``import(`rolldown`)`` is in
      // this very build -- so a lazy import of it would be invisible to a quote
      // pattern. The inlined warning ends in the project's URL, which has a `/`
      // in front of the name, so it is not mistaken for one
      expect(chunks.some((chunk) => /[`"']magic-string[`"']/.test(chunk))).toBe(false);
      // its own warning text, which survives minification where a name does not.
      // The words and not the URL after them: 1.5.1 moved the project from
      // `rich-harris/magic-string` to `made-in-common/magic-string`, and a URL
      // is the part of a message most likely to change
      expect(
        chunks.some((chunk) =>
          chunk.includes(
            'The final argument to magicString.overwrite(...) should be an options object'
          )
        )
      ).toBe(true);
    });

    it('should answer --version when run as a real process', () => {
      const result = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf-8' });
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe(pkg.version);
    });

    it('should answer --help when run as a real process', () => {
      const result = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf-8' });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('sigil');
      expect(result.stdout).toContain('--version');
    });

    it('should fail loudly on an argument it does not understand', () => {
      const result = spawnSync(process.execPath, [bin, 'nonsense'], { encoding: 'utf-8' });
      expect(result.status).not.toBe(0);
      expect(result.stderr).not.toBe('');
    });
  });
});
