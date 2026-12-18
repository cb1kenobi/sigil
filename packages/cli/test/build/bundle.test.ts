import {
  type BuiltChunk,
  bundleApp,
  chunkLoads,
  inlinedDirectories,
  inlinedPackages,
  rawJsxIn,
  undo,
  WORK_DIR,
} from '../../src/build/bundle.js';
import { discoverApp, landsAt, readAppCommands } from '../../src/build/discover.js';
import { parseModule } from '../../src/build/parse-module.js';
import { resolveCommandTree } from '../../src/build/tree.js';
import { buildOutDir } from '../../src/commands/_inspect.ts';
import { readSigilConfig } from '../../src/config.js';
import { copyFixture, linkedFixture } from '../copy-fixture.ts';
import { tempDir } from '../temp.js';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, expect } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = resolve(__dirname, '../fixtures/buildable');

let out: string;
let bin: string;
let chunks: readonly BuiltChunk[];

/**
 * Every module specifier the bundle imports, static and dynamic.
 *
 * Read off the parser's own module record rather than matched with a regex.
 * The naive pattern found `Error(\`...command name from "${e}"\`)` -- the word
 * "from" inside a message, followed by a quoted template -- and a test that
 * reports a dependency an app does not have is worse than no test.
 */
function bundleSpecifiers(dir_ = out): string[] {
  const found: string[] = [];

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);

      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!path.endsWith('.mjs')) {
        continue;
      }

      const source = readFileSync(path, 'utf-8');
      const parsed = parseModule(path, source);

      for (const imported of parsed.module.staticImports) {
        found.push(imported.moduleRequest.value);
      }
      for (const exported of parsed.module.staticExports) {
        for (const entry_ of exported.entries) {
          if (entry_.moduleRequest) {
            found.push(entry_.moduleRequest.value);
          }
        }
      }
      for (const dynamic of parsed.module.dynamicImports) {
        // a dynamic import's request is a span rather than a value, because it
        // need not be a literal at all -- and a computed one is not a
        // dependency, it is code choosing a module at run time. Only a literal
        // can name a package the app would have to have installed
        const request = source.slice(dynamic.moduleRequest.start, dynamic.moduleRequest.end);
        if (/^["']/.test(request)) {
          found.push(request);
        }
      }
    }
  };

  walk(dir_);
  return found.map((specifier) => specifier.replace(/^["'`]|["'`]$/g, ''));
}

/** Runs the built executable. */
function run(...argv: string[]) {
  // through `node` rather than by executing the file, because a shebang is not
  // how anything starts on Windows: `spawnSync(bin, ...)` there comes back with
  // a null status and no stdout at all, so every assertion below failed on a
  // bundle that was perfectly fine. The rule is already written down for the
  // way the build invokes `tsc`; this is the same rule, applied to the build's
  // own output.
  //
  // What that gives up is proof the shebang line works, which is what the
  // test below is for.
  //
  // `cwd` somewhere unrelated on purpose: a built app must not depend on where
  // it is run from, and the fixture's own directory would hide it if it did
  return spawnSync(process.execPath, [bin, ...argv], { cwd: tmpdir(), encoding: 'utf-8' });
}

/**
 * `sigil build`: one process in, zero dependencies out.
 *
 * The claim the whole ticket rests on, and the only place it can be asserted is
 * against a bundle that was actually written and actually run. Everything above
 * this reads source or prints it; this spawns the result.
 */
describe('two builds of one app at once', () => {
  const shared = resolve(__dirname, '../fixtures/two-trees');
  const workDir = join(shared, 'node_modules', '.sigil');

  /**
   * What a build left in the work directory.
   *
   * Absent and empty are the same answer -- the claim is that no *directory* is
   * left behind, and whether the parent happens to exist is incidental: a build
   * that threw before naming anything never creates it, and one that finished
   * leaves it empty.
   */
  const leftBehind = () => (existsSync(workDir) ? readdirSync(workDir) : []);

  let outA: string;
  let outB: string;

  beforeAll(async () => {
    outA = mkdtempSync(join(tmpdir(), 'sigil-two-a-'));
    outB = mkdtempSync(join(tmpdir(), 'sigil-two-b-'));

    // cleared first, so that what is asserted afterwards is what *these* builds
    // left rather than what the directory happened to hold. A stale entry from
    // an older layout, or from a build somebody interrupted, is otherwise enough
    // to fail a test about cleanup -- which would make it a test about the
    // checkout
    rmSync(workDir, { force: true, recursive: true });

    const found = discoverApp(shared);

    // the same app, two different trees, both builds in flight at once. In one
    // process rather than two, which is enough and is the cheaper test: the
    // entry is written *synchronously* and read later, during `bundle.write()`,
    // so interleaving two awaited builds puts a write between the other's write
    // and its read -- which is exactly the window two processes hit
    await Promise.all([
      bundleApp({
        app: found,
        binName: 'two-trees',
        out: outA,
        tree: resolveCommandTree(join(shared, 'treeA')),
      }),
      bundleApp({
        app: found,
        binName: 'two-trees',
        out: outB,
        tree: resolveCommandTree(join(shared, 'treeB')),
      }),
    ]);
  }, 60_000);

  afterAll(() => {
    rmSync(outA, { force: true, recursive: true });
    rmSync(outB, { force: true, recursive: true });
  });

  it('should bake each build’s own command tree, not the other’s', () => {
    // the defect this is named for was not a flaky failure but a **silently
    // wrong bundle**: the generated entry went to one path per *app*, so the
    // build that wrote last won for both. Measured before the fix, four runs out
    // of four, with the winner flipping by scheduling -- and exit 0 either way,
    // which is why nothing caught it
    const a = readFileSync(join(outA, 'two-trees.mjs'), 'utf-8');
    const b = readFileSync(join(outB, 'two-trees.mjs'), 'utf-8');

    expect(a).toContain('onlyA');
    expect(a).not.toContain('onlyB');
    expect(b).toContain('onlyB');
    expect(b).not.toContain('onlyA');
  });

  it('should leave nothing behind when a throw lands between naming and writing', async () => {
    // the window this closed: the entry used to be *written* before the `try`
    // that removes its directory, so any throw in between leaked one. Provoked
    // the way review round 2 found it -- an `external` that is not an array
    // throws out of `flatMap` while the options object is still being built,
    // which is after the name is chosen and before `write()`. `sigil build`
    // cannot reach it (`--external` is `multiple: true`, so argv always gives an
    // array) and `bundleApp` is not published, so this asserts the invariant
    // rather than a user-facing path: no way out of this function leaves a
    // directory
    rmSync(workDir, { force: true, recursive: true });

    const bad = mkdtempSync(join(tmpdir(), 'sigil-two-bad-'));

    await expect(
      bundleApp({
        app: discoverApp(shared),
        binName: 'two-trees',
        external: 'not-an-array' as unknown as string[],
        out: bad,
        tree: resolveCommandTree(join(shared, 'treeA')),
      })
    ).rejects.toThrow();

    expect(leftBehind()).toStrictEqual([]);

    rmSync(bad, { force: true, recursive: true });
  }, 60_000);

  it('should leave nothing behind in the work directory', () => {
    // the entry is this build's alone, so it is removed again -- the alternative
    // is `node_modules/.sigil` accumulating one directory per output anybody
    // ever built to
    expect(leftBehind()).toStrictEqual([]);
  });

  describe('where each build generates', () => {
    /**
     * The generated entry's path, read back out of a build's sourcemap.
     *
     * The only place it is observable after the fact, because the directory is
     * removed on the way out -- and it is a real consumer's view of it rather
     * than a peek at an internal, since `sources` is what a debugger reads.
     */
    async function entryPath(dir: string, tree = join(shared, 'treeA')) {
      await bundleApp({
        app: discoverApp(shared),
        binName: 'two-trees',
        out: dir,
        sourcemap: true,
        tree: resolveCommandTree(tree),
      });

      const map = JSON.parse(readFileSync(join(dir, 'two-trees.mjs.map'), 'utf-8')) as {
        sources: string[];
      };

      return map.sources.find((source) => source.includes('.sigil'))!;
    }

    let mapped: string;

    beforeAll(async () => {
      mapped = await entryPath(outA);
    }, 60_000);

    it('should name a directory per output, so two outputs cannot share one', async () => {
      // what makes the tree test above true rather than lucky
      expect(await entryPath(outB)).not.toStrictEqual(mapped);
    }, 60_000);

    it('should put the generated entry in the map at all', () => {
      // the two assertions below compare what `entryPath()` found, and it finds
      // it with `.find()`: if no source matched, the reproducibility one would
      // be comparing `undefined` to `undefined` and pass. The pair catches that
      // between them -- the per-output test is a `not` -- but a test that holds
      // only because of its neighbour is one somebody deletes
      expect(mapped).toBeDefined();
      expect(mapped).toContain('entry.mjs');
    });

    it('should name it widely enough that two real outputs cannot collide', () => {
      // the width is the claim, not decoration. Twelve hex characters shipped
      // first and is 48 bits: a search of twenty million paths found
      // `/tmp/sigil-c-10001357` and `/tmp/sigil-c-11986969` sharing
      // `94e17cf76917` in about ten seconds, and building two trees into those
      // two outputs put the same one in both bundles -- this defect back, with
      // two outputs sharing no file. Sixteen puts that search at 2^32
      expect(mapped).toMatch(/[/\\]\.sigil[/\\][0-9a-f]{16}[/\\]entry\.mjs$/);
    });

    it('should name the same directory for the same output, so a build is reproducible', async () => {
      // a random name closes the defect too -- `mkdtempSync` was the first
      // version -- and costs this: the name reaches the sourcemap, so two
      // identical builds would differ in bytes. This repo asserts its own build
      // is a byte-identical fixed point, and it survived a random name only
      // because the toolchain builds with `--no-sourcemap`
      expect(await entryPath(outA)).toStrictEqual(mapped);
    }, 60_000);
  });
});

describe('bundling an app', () => {
  beforeAll(async () => {
    out = tempDir('sigil-build-');

    const found = discoverApp(app);
    const declared = readAppCommands(found);
    const dir = declared.commands?.kind === 'directory' ? declared.commands.dir : '';
    const tree = resolveCommandTree(dir);

    const result = await bundleApp({ app: found, binName: 'buildable', out, tree });
    bin = result.bin;
    chunks = result.chunks;
  }, 60_000);

  it('should write a shebang', () => {
    // asserted everywhere, because the line is in the file whoever built it:
    // a bundle built on Windows and published from there still has to run on
    // a machine that reads shebangs
    expect(readFileSync(bin, 'utf-8').startsWith('#!/usr/bin/env node')).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('should set the executable bit', () => {
    // a shebang without the bit is a file nobody can run -- on a platform
    // that has one. Windows has no execute bit, so `mode & 0o111` is always
    // 0 there and the assertion was failing on a correct build; what makes a
    // bin runnable on Windows is the shim npm writes, which is npm's to do
    // and not this build's.
    expect(statSync(bin).mode & 0o111).toBeGreaterThan(0);
  });

  it('should depend on nothing but itself and node', () => {
    // the promise in the ticket's title. Every specifier is either a relative
    // chunk or a node builtin -- a bare one would be a package the built app
    // reaches for at run time, which is the whole thing this exists to avoid
    const bare = bundleSpecifiers().filter(
      (specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:')
    );

    expect(bare).toStrictEqual([]);
  });

  it('should import nothing from outside the output directory', () => {
    // a relative specifier that climbs out of the bundle is the same failure
    // as a bare one wearing a different hat: the app would reach for a file
    // that is not shipped with it
    const escaping = bundleSpecifiers().filter((specifier) => specifier.startsWith('..'));

    expect(escaping).toStrictEqual([]);
  });

  it('should run with no node_modules anywhere near it', () => {
    // the same claim from the other side: it was copied nowhere, but it is run
    // from a directory with no package of any kind above it
    const result = run('--help');

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage: buildable');
  });

  it('should dispatch a command', () => {
    expect(run('greet').stdout.trim()).toBe('hello world');
  });

  it('should dispatch a command with an argument', () => {
    expect(run('greet', 'sigil').stdout.trim()).toBe('hello sigil');
  });

  it('should dispatch a subcommand', () => {
    expect(run('db', 'migrate').stdout.trim()).toBe('migrated');
  });

  it('should have compiled a TypeScript command module', () => {
    // `greet.ts` has type annotations; nothing compiled it before the bundler
    expect(run('greet').status).toBe(0);
  });

  it('should carry the descriptions it baked in', () => {
    // the reason the static lift exists: help that lists commands by name
    // alone is not help, and a built app reads no directories to find out
    const help = run('--help').stdout;

    expect(help).toContain('say hello');
    expect(help).toContain('A fixture app that builds');
  });

  it("should carry a subcommand's description as deep as the tree goes", () => {
    // the root screen is the easy half: a nested `desc` is what the walk's
    // recursion is for, and a lift that only reached the top level would look
    // exactly like one that worked when read from `--help` alone
    expect(run('db', '--help').stdout).toContain('run migrations');
  });

  it('should bake the descriptions into the entry rather than read them from the modules', () => {
    // the claim `--help` rests on, from both sides: the entry carrying the
    // description is what says the lift happened, and the entry *not* carrying
    // the command body is what says the deferral survived it. A build that had
    // flattened the modules in to read their descriptions would satisfy the
    // first assertion and fail the second
    const entry = readFileSync(bin, 'utf-8');

    expect(entry).toContain('run migrations');
    expect(entry).not.toContain('migrated');
  });

  it('should carry the root options the app declared', () => {
    // the generated entry composes the app's schema with the baked tree, so
    // everything the app said other than `commands` survives
    expect(run('--help').stdout).toContain('Say more');
  });

  it('should hide a command it read as hidden', () => {
    const help = run('--help').stdout;

    // the fixture's hidden command is called `quiet`, which collides with the
    // `--quiet` flag the parser offers every app: a substring search over the
    // whole screen now finds that flag's own row and says nothing about the
    // command. A command is listed as a row whose first word is its name, so
    // that is what this asks
    expect(help).not.toMatch(/^\s+quiet\b/m);
    expect(help).toContain('--quiet');
    // ...and it still runs, which is what hidden means
    expect(run('quiet').stdout.trim()).toBe('quiet');
  });

  it('should put every command in its own chunk', () => {
    // a literal specifier inside a dynamic import is the one thing a bundler
    // can see, follow and split on -- so the deferral survives bundling rather
    // than being flattened into the entry
    const lazy = chunks.filter((chunk) => chunk.loads === 'dynamic').map((chunk) => chunk.name);

    expect(lazy.some((name) => name.includes('greet'))).toBe(true);
    expect(lazy.some((name) => name.includes('migrate'))).toBe(true);
  });

  it('should keep the entry small, because startup time is the metric', () => {
    // what `--help` pays for is the entry plus what it reaches; the parser and
    // the help renderer are chunks of their own, and no command body is in it
    const entry = chunks.find((chunk) => chunk.loads === 'entry')!;

    expect(entry.size).toBeLessThan(16 * 1024);
    expect(readFileSync(bin, 'utf-8')).not.toContain('hello ');
  });

  it('should call a chunk the entry imports statically startup, where every chunk was lazy', () => {
    // SIG-353: every chunk but the entry was labelled `lazy`, so the 12 kB a
    // scaffolded app's entry imports statically -- paid on every `--help` --
    // read as though a command had to ask for it. Asked of the entry's own
    // static imports, read off the bytes, so the graph rolldown reports and the
    // file node loads have to agree
    const parsed = parseModule(bin, readFileSync(bin, 'utf-8'));
    // a builtin is not a chunk: the runtime's own `node:async_hooks` is imported
    // from wherever rolldown put the module that holds it, which since SIG-713
    // split two shared chunks out of the root entry is the app's entry itself
    const imported = parsed.module.staticImports
      .map((one) => one.moduleRequest.value)
      .filter((specifier) => !specifier.startsWith('node:'))
      .map((specifier) => join(dirname(bin), specifier));
    const named = (chunk: BuiltChunk) => join(out, chunk.name);

    expect(imported.length).toBeGreaterThan(0);
    for (const path of imported) {
      expect(chunks.find((chunk) => named(chunk) === path)?.loads, path).toBe('startup');
    }
    // and a command body is still reached only by an `import()`
    expect(chunks.filter((chunk) => chunk.loads === 'entry')).toHaveLength(1);
    expect(chunks.find((chunk) => chunk.name.includes('greet'))?.loads).toBe('dynamic');
  });

  it('should inline everything by default', async () => {
    // the zero-dependency promise: what a built app ships is the app plus the
    // runtime, and nothing it has to find at run time
    const source = readFileSync(bin, 'utf-8');
    // a `node:` builtin is not something to find: it is the platform's
    const bare = [...source.matchAll(/from\s*["']([^."'][^"']*)["']/g)].map((match) => match[1]);
    expect(bare.filter((specifier) => !specifier!.startsWith('node:'))).toEqual([]);
  });

  it('should report a non-zero exit code from a command that failed', () => {
    expect(run('nope').status).toBe(2);
  });
});

describe('a package that cannot be inlined', () => {
  // nothing inlines a `.node`, so a package that is JavaScript around one has
  // to stay an import: its JS resolves perfectly well, gets inlined, and then
  // looks for a binary beside a file that is no longer there -- a build that
  // reports success and an executable that dies the first time it is used
  let out: string;

  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'sigil-external-'));
  });

  afterAll(() => {
    rmSync(out, { force: true, recursive: true });
  });

  it('should leave a named package as an import', async () => {
    const found = discoverApp(app);
    const tree = resolveCommandTree(join(app, 'src', 'commands'));

    const result = await bundleApp({
      app: found,
      binName: 'buildable',
      external: ['node:zlib'],
      out,
      tree,
    });

    expect(result.external).toStrictEqual(['node:zlib']);
  });
});

describe('an app whose output is JSX', () => {
  /**
   * JSX is the canonical syntax, and rolldown's default import source is
   * `react`.
   *
   * The fixture has no `tsconfig.json` on purpose: rolldown reads one when it
   * is there, so an app naming `jsxImportSource` always built correctly and the
   * defect was only ever the default. Left to it, this app built, reported
   * success, and died the first time the command was run with `Cannot find
   * package 'react'` -- the shape `--external` is written for, one option
   * along.
   */
  let jsxOut: string;
  let jsxBin: string;
  let jsxTemplates: number;

  beforeAll(async () => {
    jsxOut = mkdtempSync(join(tmpdir(), 'sigil-jsx-'));

    const jsxApp = resolve(__dirname, '../fixtures/jsx');
    const found = discoverApp(jsxApp);
    const tree = resolveCommandTree(join(jsxApp, 'src', 'commands'));

    const result = await bundleApp({ app: found, binName: 'jsx', out: jsxOut, tree });
    jsxBin = result.bin;
    jsxTemplates = result.templates;
  }, 60_000);

  afterAll(() => {
    rmSync(jsxOut, { force: true, recursive: true });
  });

  it('should compile JSX against the runtime rather than react', () => {
    // the defect, named. `react/jsx-runtime` resolves in plenty of
    // repositories and would then be *inlined*, so asserting the absence of
    // the specifier is the check that holds wherever it runs
    const bare = bundleSpecifiers(jsxOut).filter(
      (specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:')
    );

    expect(bare).toStrictEqual([]);
    // and said the other way, because an empty list is a check that passes
    // for the wrong reason the day the walk stops finding files
    expect(bundleSpecifiers(jsxOut).length).toBeGreaterThan(0);
  });

  it('should run the JSX it compiled', () => {
    // the claim only a spawned binary can make: the transform picked a runtime
    // that is in the bundle, and what it built renders
    const result = spawnSync(process.execPath, [jsxBin, 'greet', 'sigil'], {
      cwd: tmpdir(),
      encoding: 'utf-8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Hello, sigil!');
    expect(result.stdout).toContain('from a compiled JSX element');
  });

  it('should not read compiled JSX as JSX that survived', () => {
    // the false positive that would matter, asked against a bundle a real build
    // really wrote rather than against a string: this app's whole output is JSX
    // and every chunk of it has to come back clean. Two substring probes for
    // JSX reported this bundle as holding some while the check was being
    // written -- the runtime's error strings carry `<box>`, `<text>` and
    // `<raw>`, and `panel.tsx`'s doc comment carries `jsxDEV` -- which is why
    // the answer is a parse rather than a search.
    //
    // The assertion is a second line of defence rather than the only one, and
    // it is worth knowing which: `beforeAll` already built this app *through*
    // `bundleApp()`, so a gate that false-positived here would fail the hook
    // and skip this test rather than fail on the `expect`. The suite still goes
    // red either way; the line that reports it is the hook's
    const files = readdirSync(jsxOut, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
      .map((entry) => ({
        fileName: relative(jsxOut, join(entry.parentPath, entry.name)),
        type: 'chunk',
      }));

    // said the other way too, because an empty list is a check that passes for
    // the wrong reason the day the walk stops finding files
    expect(files.length).toBeGreaterThan(0);
    expect(rawJsxIn(jsxOut, files)).toBeUndefined();
  });

  it('should compile a template and the JSX beside it in one module', () => {
    // two passes over one file, which is the shape AGENTS.md describes when it
    // says the two syntaxes live side by side in one app. The plugin's
    // `transform` runs before rolldown's own, so it is handed the module with
    // its JSX intact; nothing checked that the two compose except a module that
    // has both
    expect(jsxTemplates).toBe(1);

    const result = spawnSync(process.execPath, [jsxBin, 'greet', 'sigil'], {
      cwd: tmpdir(),
      encoding: 'utf-8',
    });

    expect(result.stdout).toContain('Hello again, sigil!');
  });
});

describe('a command whose placeholder declares an alias', () => {
  /**
   * The `alias` property on a schema's command, which worked from source and
   * did nothing in a built app.
   *
   * The build bakes a `{ desc, hidden, load }` literal per command, and the
   * module behind a `load` is not read until argv has matched the placeholder --
   * so an alias the placeholder declared and the literal left out was a spelling
   * nothing could ever match: `Unexpected argument "del"`, with `hidden` from the
   * very same placeholder surviving. It is the placeholder's `alias` and never
   * the module's that is baked; see "`name` and `alias` are deliberately _not_
   * lifted from a module" in `packages/cli/AGENTS.md` for why the module's stays
   * where it is.
   */
  let aliasOut: string;
  let aliasBin: string;

  beforeAll(async () => {
    aliasOut = mkdtempSync(join(tmpdir(), 'sigil-alias-'));

    const aliasApp = resolve(__dirname, '../fixtures/aliased');
    const found = discoverApp(aliasApp);
    const declared = readAppCommands(found);
    const commands = declared.commands?.kind === 'inline' ? declared.commands.commands : [];

    const result = await bundleApp({
      app: found,
      binName: 'aliased',
      out: aliasOut,
      tree: { commands, diagnostics: [] },
    });
    aliasBin = result.bin;
  }, 60_000);

  afterAll(() => {
    rmSync(aliasOut, { force: true, recursive: true });
  });

  /** Runs the built binary. */
  function run(...argv: string[]) {
    return spawnSync(process.execPath, [aliasBin, ...argv], { cwd: tmpdir(), encoding: 'utf-8' });
  }

  it('should run the command under an alias given as a string', () => {
    const result = run('del');

    expect(result.stderr).toBe('');
    expect(result.stdout.trim()).toBe('remove');
  });

  it('should run the command under each alias of a list', () => {
    expect(run('ls').stdout.trim()).toBe('list');
    expect(run('dir').stdout.trim()).toBe('list');
  });

  it('should still run it under its name', () => {
    expect(run('remove').stdout.trim()).toBe('remove');
  });

  it('should run a nested command under its alias', () => {
    expect(run('db', 'rm').stdout.trim()).toBe('drop');
  });

  it('should dispatch the default its placeholder declared when argv named no command', () => {
    // the same placeholder as the alias above it, and the same reason: `default`
    // is read when the command is registered, so a built app that dropped it
    // printed the namespace's help instead
    expect(run('db').stdout.trim()).toBe('drop');
  });

  it('should run a command under the labels of the name its declaration carries', () => {
    // a `name` on the declaration beats the key it sits under, and the runtime's
    // own parser turns `purge, pg` into a name and an alias -- the build keys the
    // tree by the string and parses nothing
    expect(run('pg').stdout.trim()).toBe('purge');
    expect(run('purge').stdout.trim()).toBe('purge');
    // `@zz` is an alias, and the bare `clear` is the name
    expect(run('zz').stdout.trim()).toBe('clear');
    expect(run('clear').stdout.trim()).toBe('clear');
  });

  it('should list the labels of a name string the way source does', () => {
    const help = run('--help').stdout;

    expect(help).toMatch(/^\s+purge, pg\b/m);
    expect(help).toMatch(/^\s+zz, clear\b/m);
  });

  it('should run a hidden command under its alias', () => {
    expect(run('sh').stdout.trim()).toBe('secret');
  });

  it('should keep an alias out of help, as the runtime does', () => {
    const help = run('--help').stdout;

    // a row whose first word is the name: `del` is not a row, and neither is
    // it a word anywhere else on a screen that has no reason to say it
    expect(help).toMatch(/^\s+remove\b/m);
    expect(help).toMatch(/^\s+list\b/m);
    for (const alias of ['del', 'ls', 'dir', 'sh']) {
      expect(help).not.toMatch(new RegExp(`\\b${alias}\\b`));
    }
    expect(run('db', '--help').stdout).not.toMatch(/\brm\b/);
  });

  it('should resolve an alias in completion without offering it', () => {
    const script = run('completion', 'bash').stdout;

    // the walk maps each spelling to its command, so a word already typed
    // resolves...
    expect(script).toMatch(/'remove'\|'del'\)/);
    // ...and no menu offers one, which is what a menu of `add` calls is
    expect(script).not.toMatch(/_add .*'(del|ls|dir|sh|rm)'/);
  });
});

describe('a translated app', () => {
  /**
   * A command description that is both lifted and translated, which before the
   * thunk was a choice between two.
   *
   * A tagged template is not a string literal, so `` desc: __`Build the app` ``
   * was reported as computed and the command was listed by name alone --
   * meaning an app could have the static lift or a translated description and
   * not both. The lift reads the key and the emitter prints
   * `` () => __`Build the app` ``, so the built app renders it through its own
   * catalog.
   *
   * The locale is the other half: `"locale": "de"` in the fixture's
   * `sigil.json` is baked as `defaultLocale`, which the runtime cannot read for
   * itself, and it sits at the bottom of the chain -- so the environment is
   * cleared here rather than relied on.
   */
  let i18nOut: string;
  let i18nBin: string;

  beforeAll(async () => {
    i18nOut = mkdtempSync(join(tmpdir(), 'sigil-i18n-'));

    const i18nApp = resolve(__dirname, '../fixtures/i18n');
    const found = discoverApp(i18nApp);
    const tree = resolveCommandTree(join(i18nApp, 'commands'));

    const result = await bundleApp({
      app: found,
      binName: 'i18n',
      defaultLocale: readSigilConfig(i18nApp).locale,
      out: i18nOut,
      tree,
    });
    i18nBin = result.bin;
  }, 60_000);

  afterAll(() => {
    rmSync(i18nOut, { force: true, recursive: true });
  });

  /** Runs the built binary with every locale variable cleared. */
  function run(...argv: string[]) {
    return spawnSync(process.execPath, [i18nBin, ...argv], {
      cwd: tmpdir(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        LANG: undefined,
        LC_ALL: undefined,
        LC_MESSAGES: undefined,
        SIGIL_LOCALE: undefined,
      },
    });
  }

  it('should describe a command in the locale the config named, without importing it', () => {
    const result = run('--help');

    expect(result.status).toBe(0);
    // lifted, so it is on the root screen at all...
    expect(result.stdout).toContain('build');
    // ...and translated, which is the half a baked string could not be
    expect(result.stdout).toContain('Die App bauen');
    expect(result.stdout).not.toContain('Build the app');
  });

  it('should render the framework`s own chrome in it too', () => {
    expect(run('--help').stdout).toContain('Verwendung:');
  });

  it('should let the environment beat the config`s locale', () => {
    // `defaultLocale` is the bottom of the chain, which is what makes it a
    // default rather than a second `AppOptions.locale`
    const result = spawnSync(process.execPath, [i18nBin, '--help'], {
      cwd: tmpdir(),
      encoding: 'utf-8',
      env: { ...process.env, SIGIL_LOCALE: 'en' },
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Build the app');
    expect(result.stdout).toContain('Usage:');
  });
});

describe('a version and a default locale the schema states', () => {
  /**
   * `sigil build` baked the manifest's `version` over the schema's own, so
   * `main({ schema })` printed `9.9.9` and the built app `1.0.0` (SIG-536).
   *
   * The bake is a fallback now, and the precedence has two halves worth pinning
   * from both sides: a **string** the schema states wins, and a **function**
   * still does not -- it is the spelling `Schema.version` documents for an app
   * reading its own `package.json` off `import.meta.url`, which a bundle moves.
   * `defaultLocale` is the same minus the function.
   *
   * Each variant is its own copy of `buildable` with the manifest at `1.0.0`,
   * built and run for real, since the generated text says nothing about what
   * the bundle answers.
   */
  const MANIFEST = '1.0.0';

  /** Builds a copy of `buildable` whose entry is `schema`; returns the app and its bin. */
  async function variant(name: string, schema: string, files: Record<string, string> = {}) {
    const dir = linkedFixture(app, `sigil-version-${name}-`);
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        dependencies: { '@ttylabs/sigil': '*' },
        name: 'buildable',
        type: 'module',
        version: MANIFEST,
      })
    );
    writeFileSync(join(dir, 'src', 'index.ts'), schema);
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), text);
    }

    const found = discoverApp(dir);
    const result = await bundleApp({
      app: found,
      binName: 'buildable',
      defaultLocale: readSigilConfig(dir).locale,
      out: join(dir, 'dist'),
      tree: resolveCommandTree(join(dir, 'src', 'commands')),
    });

    return { bin: result.bin, dir };
  }

  /** Runs a built bin with every locale variable cleared. */
  function built(bin: string, ...argv: string[]) {
    return spawnSync(process.execPath, [bin, ...argv], {
      cwd: tmpdir(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        LANG: undefined,
        LC_ALL: undefined,
        LC_MESSAGES: undefined,
        SIGIL_LOCALE: undefined,
      },
    });
  }

  /** The same schema from source, which is what the built app has to agree with. */
  function fromSource(dir: string, ...argv: string[]) {
    writeFileSync(
      join(dir, 'source.ts'),
      "import { main } from '@ttylabs/sigil';\nimport schema from './src/index.ts';\nawait main({ schema });\n"
    );
    return spawnSync(process.execPath, [join(dir, 'source.ts'), ...argv], {
      cwd: dir,
      encoding: 'utf-8',
    });
  }

  const header =
    "const base = { desc: 'x', name: 'buildable', baseDir: import.meta.dirname, commands: './commands' };\n";

  it('should print the version the schema declares, as source does, over the manifest`s', async () => {
    const { bin, dir } = await variant(
      'string',
      `${header}export default { ...base, version: '9.9.9' };\n`
    );

    const source = fromSource(dir, '--version');
    expect(source.stdout).toBe('9.9.9\n');

    const result = built(bin, '--version');
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(source.stdout);
  }, 60_000);

  it('should print a version stated by an async schema function', async () => {
    const { bin } = await variant(
      'async',
      `${header}export default async () => ({ ...base, version: '9.9.9' });\n`
    );

    expect(built(bin, '--version').stdout).toBe('9.9.9\n');
  }, 60_000);

  it('should fill in the manifest`s version when the schema declares none', async () => {
    const { bin } = await variant('none', `${header}export default base;\n`);

    expect(built(bin, '--version').stdout).toBe(`${MANIFEST}\n`);
  }, 60_000);

  it('should still replace a version function, which reads a path a bundle moves', async () => {
    // `dist/buildable.mjs` is not `src/lib/version.ts`: `../../package.json` is
    // the app's own manifest from the one and the directory above the app from
    // the other. Left to win, the function throws ENOENT out of `--version` --
    // measured, which is what keeps the string rule from being a plain `??`
    const { bin, dir } = await variant(
      'function',
      `import { version } from './lib/version.ts';\n${header}export default { ...base, version };\n`,
      {
        'src/lib/version.ts':
          "import { readFileSync } from 'node:fs';\n" +
          "export const version = (): string =>\n  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf-8')).version;\n",
      }
    );

    // from source it is the function, reading the manifest two directories up
    expect(fromSource(dir, '--version').stdout).toBe(`${MANIFEST}\n`);

    const result = built(bin, '--version');
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(`${MANIFEST}\n`);
  }, 60_000);

  it('should keep the locale the schema declares over the one `sigil.json` names', async () => {
    const i18n = {
      'sigil.json': JSON.stringify({ locale: 'de' }),
      'src/commands/build.ts': "export default { desc: 'Build the app', run() {} };\n",
      'src/locales/de.json': JSON.stringify({
        'Build the app': 'Die App bauen',
        'Usage:': 'Verwendung:',
      }),
    };
    const localized = (extra: string) =>
      `${header.replace('};', `, locales: { de: () => import('./locales/de.json', { with: { type: 'json' } }) }${extra} };`)}export default base;\n`;

    const config = await variant('locale-config', localized(''), i18n);
    const schema = await variant('locale-schema', localized(", defaultLocale: 'en'"), i18n);

    // the control: with the schema silent the config's locale is the answer
    expect(built(config.bin, '--help').stdout).toContain('Verwendung:');
    // and the schema's own beats it, as it does from source
    expect(built(schema.bin, '--help').stdout).toContain('Usage:');
    expect(built(schema.bin, '--help').stdout).not.toContain('Verwendung:');
  }, 60_000);
});

describe('an import nothing can resolve', () => {
  /**
   * The gate that had never fired.
   *
   * `rolldown()` builds nothing -- rolldown's own documentation says the module
   * graph is not built until a method on the bundle is called -- so the check
   * that used to sit between it and `write()` asked an empty array every time.
   * A *relative* specifier is a hard error from rolldown itself, which is why
   * this went unnoticed; a *bare* one is downgraded to "treating it as an
   * external dependency", which is exactly the shape the gate exists for: the
   * bundle reaches for a package at run time and the build says it succeeded.
   *
   * The case is the one AGENTS.md already records as what found the gate in the
   * first place -- "a fixture app with no real `node_modules` built
   * 'successfully' while importing `@ttylabs/sigil` at run time" -- reproduced
   * by copying an app somewhere with no workspace above it. Nothing is planted:
   * the unresolvable import is the runtime itself, which is what makes the
   * failure the real one rather than a contrived one.
   */
  let out_: string;
  let app_: string;

  beforeAll(() => {
    out_ = mkdtempSync(join(tmpdir(), 'sigil-unresolved-out-'));
    app_ = mkdtempSync(join(tmpdir(), 'sigil-unresolved-app-'));
    // without the fixture's `node_modules`, which is this test's own premise as
    // well as the race `copyFixture()` exists for: the copy is made so that
    // nothing above it or inside it resolves the runtime
    copyFixture(app, app_);
  });

  afterAll(() => {
    rmSync(out_, { force: true, recursive: true });
    rmSync(app_, { force: true, recursive: true });
  });

  it('should refuse the build and leave nothing behind', async () => {
    const found = discoverApp(app_);
    const tree = resolveCommandTree(join(app_, 'src', 'commands'));

    const failure = await bundleApp({
      app: found,
      binName: 'buildable',
      out: out_,
      tree,
    }).then(
      // spelled out rather than `rejects.toThrow`, so that a build which
      // *succeeded* fails the assertion with a sentence instead of with chai
      // complaining about `undefined`
      () => '(the build succeeded)',
      (error: unknown) => (error as Error).message
    );

    // named rather than matched loosely, so the test cannot pass because
    // something else went wrong on the way
    expect(failure).toContain('could not be resolved');
    expect(failure).toContain('@ttylabs/sigil');

    // the other half, and the reason the check cannot simply be moved after
    // the write and left there: a bundle that would die the first time it was
    // run is what the refusal is about, so handing it over anyway would answer
    // the question and then give the wrong answer
    expect(readdirSync(out_)).toStrictEqual([]);
  });
});

describe('unwinding a refused build', () => {
  /**
   * `undo()` is asserted directly, because rolldown will not produce the name
   * that reaches the guard.
   *
   * A reported `fileName` is joined onto the output directory and `join()`
   * normalises, so `../precious.txt` resolves to a file *beside* the output
   * directory -- and for one commit that file was deleted, because the
   * separator check written next to the unlink only protected the directory
   * climb. rolldown 1.2.11 refuses such a name before writing anything
   * (`INVALID_OPTION` for an entry, `FILE_NAME_OUTSIDE_OUTPUT_DIRECTORY` for a
   * chunk), so there is no build that demonstrates it and the only way to
   * assert the guard is to call the function.
   */
  let base: string;
  let out: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'sigil-undo-'));
    out = join(base, 'dist');
    mkdirSync(join(out, 'chunks'), { recursive: true });
  });

  afterEach(() => {
    rmSync(base, { force: true, recursive: true });
  });

  it('should remove what the build wrote, directory included', () => {
    writeFileSync(join(out, 'app.mjs'), 'x');
    writeFileSync(join(out, 'chunks', 'a.mjs'), 'x');
    writeFileSync(join(out, 'chunks', 'a.mjs.map'), 'x');

    undo(out, [
      { fileName: 'app.mjs' },
      { fileName: 'chunks/a.mjs' },
      { fileName: 'chunks/a.mjs.map' },
    ]);

    // the sourcemaps are assets in the same list, which is why they go too
    expect(readdirSync(out)).toStrictEqual([]);
  });

  it('should keep a directory something else is using', () => {
    // an `--out` the build was told not to clean may hold somebody else's
    // files, so emptiness is what bounds the climb
    writeFileSync(join(out, 'chunks', 'a.mjs'), 'x');
    writeFileSync(join(out, 'chunks', 'index.html'), 'mine');

    undo(out, [{ fileName: 'chunks/a.mjs' }]);

    expect(readdirSync(join(out, 'chunks'))).toStrictEqual(['index.html']);
  });

  it('should carry on past something it cannot remove', () => {
    // the unwind runs on a failure path, so what has to survive it is the error
    // the build was about to report. `force` covers a file that is not there
    // and not a name that turns out to be a directory, which is
    // `ERR_FS_EISDIR` -- unreachable through rolldown, and the cost of not
    // guarding it is a message about the file system in place of the real one
    mkdirSync(join(out, 'oops'));
    writeFileSync(join(out, 'app.mjs'), 'x');

    expect(() => undo(out, [{ fileName: 'oops' }, { fileName: 'app.mjs' }])).not.toThrow();
    expect(existsSync(join(out, 'app.mjs'))).toBe(false);
  });

  it('should refuse a path that climbs out of the output directory', () => {
    const precious = join(base, 'precious.txt');
    writeFileSync(precious, 'keep me');

    undo(out, [{ fileName: '../precious.txt' }, { fileName: 'chunks/../../precious.txt' }]);

    expect(existsSync(precious)).toBe(true);
  });

  it('should not read dist-old as being inside dist', () => {
    // the separator, without which a prefix test says yes to a sibling
    const sibling = join(base, 'dist-old');
    mkdirSync(sibling);
    writeFileSync(join(sibling, 'a.mjs'), 'keep me');

    undo(out, [{ fileName: '../dist-old/a.mjs' }]);

    expect(existsSync(join(sibling, 'a.mjs'))).toBe(true);
  });
});

describe('a bundle that still holds JSX', () => {
  /**
   * `"jsx": "preserve"` asks for no transform at all, and rolldown obeys.
   *
   * The same failure shape as a bundle that reaches for `react`: the build
   * reports success and the executable dies the first time it is used, here with
   * `Unexpected token '<'`. It is a refusal rather than a thing the build
   * honours, because `preserve` means "another tool compiles this" and a bundle
   * is the end of the pipeline -- there is no other tool, so the only executable
   * the setting can produce is one that will not parse.
   *
   * The fixture differs from `jsx-dev/` by one tsconfig field, and it
   * type-checks: `preserve` still checks the JSX against the `JSX` namespace
   * `jsxImportSource` names, so this is an app the build has to refuse on its own
   * rather than one the type-check has already refused.
   */
  let out_: string;

  beforeAll(() => {
    out_ = mkdtempSync(join(tmpdir(), 'sigil-preserve-'));
  });

  afterAll(() => {
    rmSync(out_, { force: true, recursive: true });
  });

  it('should refuse the build, name the setting, and leave nothing behind', async () => {
    const preserveApp = resolve(__dirname, '../fixtures/jsx-preserve');
    const found = discoverApp(preserveApp);
    const tree = resolveCommandTree(join(preserveApp, 'src', 'commands'));

    const failure = await bundleApp({
      app: found,
      binName: 'jsx-preserve',
      out: out_,
      tree,
    }).then(
      // spelled out rather than `rejects.toThrow`, so a build that *succeeded*
      // fails the assertion with a sentence instead of with chai complaining
      // about `undefined` -- the shape the unresolved-import test uses
      () => '(the build succeeded)',
      (error: unknown) => (error as Error).message
    );

    expect(failure).toContain('still holds JSX');
    // the setting is the fix, so the message has to name it: a message about a
    // syntax error in generated code sends the author looking at the generated
    // code, which is not where the problem is
    expect(failure).toContain('"jsx"');
    expect(failure).toContain('tsconfig.json');
    // and which chunk, because an app with one `.tsx` among fifty modules has
    // to be able to find it
    expect(failure).toMatch(/chunks\/.*\.mjs/);

    // the same reason the unresolved gate unwinds: a bundle that would die the
    // first time it was run is what the refusal is about
    expect(readdirSync(out_)).toStrictEqual([]);
  }, 60_000);
});

describe('recognising JSX in what was written', () => {
  /**
   * `rawJsxIn()` is asserted directly, because two of the three answers it gives
   * cannot be reached through a bundler.
   *
   * Only `"jsx": "preserve"` on a `.tsx` produces the positive case -- measured,
   * `react-native` is compiled by rolldown despite `tsc` preserving it, and
   * `compilerOptions.jsx` does not reach a `.jsx` at all. Nothing rolldown emits
   * fails to parse for any *other* reason, which is the case this deliberately
   * leaves alone, so a call is the only way to ask about it.
   */
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sigil-rawjsx-'));
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  /** Writes a chunk and returns what `rolldown` would have reported for it. */
  function chunk(name: string, code: string) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), code);
    return { fileName: name, type: 'chunk' };
  }

  it('should say nothing about a bundle that parses', () => {
    expect(
      rawJsxIn(dir, [
        chunk('app.mjs', 'const a = 1;\nexport { a };\n'),
        // the shapes the substring probes got wrong while this was written:
        // a `<` in an operator, and the runtime's own error strings
        chunk('chunks/a.mjs', 'export const t = (a, b) => a < b ? `<text>` : "<box>";\n'),
      ])
    ).toBeUndefined();
  });

  it('should name the chunk that is JSX rather than JavaScript', () => {
    expect(
      rawJsxIn(dir, [
        chunk('app.mjs', 'export const ok = 1;\n'),
        chunk(
          'chunks/p.mjs',
          'function P({who}){return<text class="h">Hi, {who}!</text>}export{P};\n'
        ),
      ])
    ).toBe('chunks/p.mjs');
  });

  it('should find a fragment, and one nested anywhere', () => {
    // the walk is `visitorKeys`-driven rather than a list of node types, so a
    // JSX element somewhere the shape of this file never anticipated is still
    // found. A fragment is the other node kind, and `<></>` is what a component
    // returning several children compiles from
    expect(rawJsxIn(dir, [chunk('a.mjs', 'export const e = <></>;\n')])).toBe('a.mjs');
    expect(
      rawJsxIn(dir, [
        chunk('b.mjs', 'export const f = () => ({ k: [0, () => (c ? <text>x</text> : null)] });\n'),
      ])
    ).toBe('b.mjs');
  });

  it('should leave a chunk that parses as neither alone', () => {
    // not this failure, and refusing it would risk failing a build that works:
    // `oxc-parser` and the oxc inside rolldown are separately versioned, so a
    // grammar this one is behind on would read as a broken bundle
    expect(rawJsxIn(dir, [chunk('app.mjs', 'const = = ;\n')])).toBeUndefined();
  });

  it('should not read a module-only syntax error as JSX', () => {
    // the false positive the first version of this had, and the reason the
    // answer is a JSX *node* rather than a parse differential. The extension
    // moves two axes, not one: a `.mjs` is always a module while a `.jsx` with
    // no `import` or `export` is inferred a **script**, and a script is allowed
    // things a module is not -- so every module-only error read as "JSX must be
    // why". Found by review with the Annex B HTML comment; the other four are
    // what hunting the class turned up, and the class was never enumerated,
    // which is the whole argument against inferring.
    //
    // Each of these is a chunk node genuinely cannot load, so the conservative
    // answer is not that it is fine -- only that JSX is not why, and a message
    // naming `jsx` would send the author somewhere there is nothing to find
    for (const [label, code] of [
      ['an HTML comment', '<!-- c\nconsole.log(1);\n'],
      ['an HTML close comment', 'x = 1;\n-->\n'],
      ['await as a variable', 'var await = 1;\nconsole.log(await);\n'],
      ['await as a class name', 'class await {}\nnew await();\n'],
      ['await as a label', 'await: for (;;) break await;\n'],
    ] as const) {
      expect(rawJsxIn(dir, [chunk('app.mjs', code)]), label).toBeUndefined();
    }
  });

  it('should still find JSX in a chunk a module is not allowed to be', () => {
    // the other half of the entry above, and the one that defends the decision
    // *not* to pin `sourceType: 'module'` on the JSX parse. Pinning it is the
    // obvious tidy-up once the source type is known to be the confounder, and it
    // is a false-negative machine: measured over 180 combinations of a name, a
    // body and a JSX element it loses the JSX in 50 -- every chunk that holds
    // real JSX *and* something a module may not do, where the pinned parse fails
    // before the walk can see anything.
    //
    // Both clauses are still right about these: node cannot load them, and JSX
    // is genuinely why they will not parse as JavaScript
    for (const [label, prefix] of [
      ['await as a variable', 'var await = 1;\n'],
      ['await as a label', 'await: for (;;) break await;\n'],
      ['an HTML comment', '<!-- c\n'],
    ] as const) {
      expect(
        rawJsxIn(dir, [chunk('app.mjs', `${prefix}const p = <text class="h">hi</text>;\n`)]),
        label
      ).toBe('app.mjs');
    }
  });

  it('should not read an asset, and not report one that is JSX', () => {
    // an asset is not a module, which is the line `escapeControls()` draws, and
    // finding a test for that took three goes. A *sourcemap* fails both parses
    // and falls into the conservative branch anyway, measured, so a test using
    // one is green with the skip deleted. An asset named `.jsx` parses as JSX on
    // the first call, so a test using one is green too. What is left is the two
    // things the skip really decides, and both are asserted because each covers
    // what the other does not:
    //
    // an asset with no file behind it is never **opened** -- without the skip
    // this is an `ENOENT` rather than an answer...
    expect(rawJsxIn(dir, [{ fileName: 'nothing-here.map', type: 'asset' }])).toBeUndefined();

    // ...and an asset that really is JSX under a name that is not is never
    // **reported**, which is the half a `try`/`catch` around the read could
    // otherwise fake. `notes.map` is what an app shipping a template as an asset
    // looks like: the `.map` parse fails and the `.map.jsx` parse succeeds, so
    // the discriminator would name it
    writeFileSync(join(dir, 'notes.map'), 'const a = <text>x</text>;\n');

    expect(rawJsxIn(dir, [{ fileName: 'notes.map', type: 'asset' }])).toBeUndefined();
  });
});

describe('when each written chunk loads', () => {
  /** A chunk as rolldown reports it, reduced to what the labels read. */
  const chunk = (fileName: string, imports: string[] = [], isEntry = false) => ({
    fileName,
    imports,
    isEntry,
    type: 'chunk',
  });

  it('should call the static closure of the entry startup, and only that', () => {
    // `shared` is reached through `runtime`, not by the entry directly, and it
    // loads at startup all the same. `cmd` is reached through no static import
    // from the entry at all, so it is dynamic, and so is what only it imports
    const loads = chunkLoads([
      chunk('app.mjs', ['runtime.mjs'], true),
      chunk('runtime.mjs', ['shared.mjs']),
      chunk('shared.mjs'),
      chunk('cmd.mjs', ['cmd-dep.mjs', 'shared.mjs']),
      chunk('cmd-dep.mjs'),
      { fileName: 'app.mjs.map', type: 'asset' },
    ]);

    expect(Object.fromEntries(loads)).toStrictEqual({
      'app.mjs': 'entry',
      'app.mjs.map': 'dynamic',
      'cmd-dep.mjs': 'dynamic',
      'cmd.mjs': 'dynamic',
      'runtime.mjs': 'startup',
      'shared.mjs': 'startup',
    });
  });

  it('should end on a cycle between two chunks', () => {
    // rolldown does emit one, and a walk that queued a chunk every time it was
    // reached rather than the first time would never finish
    const loads = chunkLoads([
      chunk('app.mjs', ['a.mjs'], true),
      chunk('a.mjs', ['b.mjs']),
      chunk('b.mjs', ['a.mjs', 'app.mjs']),
    ]);

    expect(Object.fromEntries(loads)).toStrictEqual({
      'a.mjs': 'startup',
      'app.mjs': 'entry',
      'b.mjs': 'startup',
    });
  });

  it('should call a chunk with no static path from the entry dynamic, whoever imports it', () => {
    // a chunk only a dynamic chunk imports statically still loads only when that
    // dynamic one does, which is the case `isDynamicEntry` alone would mislabel:
    // it is not a dynamic entry, and it is not loaded at startup either
    const loads = chunkLoads([
      chunk('app.mjs', [], true),
      chunk('cmd.mjs', ['dep.mjs']),
      chunk('dep.mjs'),
    ]);

    expect(loads.get('dep.mjs')).toBe('dynamic');
  });
});

describe('the inlined packages', () => {
  it('should break a tie in size by code unit, not by the process locale', () => {
    // SIG-238. Largest first, and two packages of exactly one size are what
    // the tie-break decides -- which a real bundle produces only by
    // coincidence, so this hands it an output rather than building one. No
    // collation puts `B` before `a` or `a-b` before `a_b`, and code-unit order
    // puts both first, so this fails under `localeCompare` on every machine.
    // `B` is not a name npm would publish, but a manifest's `name` is read as
    // written, and the hyphen and the underscore are both names it would
    const root = tempDir('sigil-inlined-order-');
    const modules: Record<string, { renderedLength: number }> = {};

    for (const [name, size] of [
      ['a_b', 10],
      ['a', 10],
      ['big', 20],
      ['a-b', 10],
      ['B', 10],
    ] as const) {
      const dir = join(root, 'node_modules', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name }));
      modules[join(dir, 'index.js')] = { renderedLength: size };
    }

    const found = inlinedPackages(root, join(root, 'entry.js'), [{ modules, type: 'chunk' }]);

    expect(found.map(({ name }) => name)).toEqual(['big', 'B', 'a', 'a-b', 'a_b']);
  });

  it('should carry the runtimes a package says it cannot be inlined under, and nothing it cannot read', () => {
    // SIG-1090. `"sigil": { "external" }` in a dependency's own manifest, read by the
    // walk that already reads each manifest for its name. A dependency is not the
    // app's to fix, so a value that names no runtime says nothing rather than failing
    const root = tempDir('sigil-inlined-external-');
    const modules: Record<string, { renderedLength: number }> = {};

    for (const [name, sigil] of [
      ['listed', { external: ['node', 'deno', 5, 'node'] }],
      ['spelled', { external: 'node' }],
      ['both', { external: ['bun', 'node'] }],
      ['plain', undefined],
      ['nonsense', { external: { node: true } }],
      ['scalar', 'node'],
    ] as const) {
      const dir = join(root, 'node_modules', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, sigil }));
      modules[join(dir, 'index.js')] = { renderedLength: 1 };
    }

    const found = inlinedPackages(root, join(root, 'entry.js'), [{ modules, type: 'chunk' }]);
    const by = Object.fromEntries(found.map((pkg) => [pkg.name, pkg]));

    expect(by.listed).toStrictEqual({ bytes: 1, externalOn: ['node'], name: 'listed' });
    expect(by.spelled?.externalOn).toStrictEqual(['node']);
    expect(by.both?.externalOn).toStrictEqual(['bun', 'node']);
    // absent rather than empty, so a package that says nothing is reported as before
    for (const name of ['plain', 'nonsense', 'scalar']) {
      expect(by[name]).toStrictEqual({ bytes: 1, name });
    }
  });

  describe('an app reached through a link', () => {
    // SIG-1260. A module id is a real path and a root is whatever the caller spelled, so an app
    // named through a link -- `/var` for `/private/var` on macOS, where the temporary directory
    // is -- was none of its own modules, and its own manifest was a package the bundle inlined.
    // The link is made here rather than taken from the temporary directory, so this fails on every
    // platform; a junction, which Windows makes without a privilege
    const reached = (): { link: string; modules: string[]; real: string } => {
      const base = landsAt(tempDir('sigil-inlined-link-'));
      const real = join(base, 'app');
      const dep = join(real, 'node_modules', 'dep');
      mkdirSync(join(real, 'src'), { recursive: true });
      mkdirSync(dep, { recursive: true });
      writeFileSync(join(real, 'package.json'), JSON.stringify({ name: 'the-app' }));
      writeFileSync(join(dep, 'package.json'), JSON.stringify({ name: 'dep' }));
      writeFileSync(join(real, 'src', 'index.js'), '');
      writeFileSync(join(real, 'src', 'util.js'), '');
      writeFileSync(join(dep, 'index.js'), '');
      const link = join(base, 'link');
      symlinkSync(real, link, 'junction');
      const own = ['index.js', 'util.js'].map((name) => join(real, 'src', name));
      return { link, modules: [...own, join(dep, 'index.js')], real };
    };

    it('should list the packages it inlined as it does through its real path', () => {
      const { link, modules, real } = reached();

      expect(inlinedDirectories(link, modules)).toStrictEqual(inlinedDirectories(real, modules));
      expect(inlinedDirectories(link, modules)).toStrictEqual([join(real, 'node_modules', 'dep')]);
    });

    it('should report the packages it inlined as it does through its real path', () => {
      const { link, modules, real } = reached();
      const output = [
        {
          modules: Object.fromEntries(modules.map((id) => [id, { renderedLength: 3 }])),
          type: 'chunk',
        },
      ];
      const entry = join(link, 'src', 'index.js');

      expect(inlinedPackages(link, entry, output)).toStrictEqual(
        inlinedPackages(real, join(real, 'src', 'index.js'), output)
      );
      expect(inlinedPackages(link, entry, output)).toStrictEqual([{ bytes: 3, name: 'dep' }]);
    });
  });
});

describe('the class evidence a bundle into a staging directory reads', () => {
  it('should not read the dist/ an earlier build left, as sigil package bundles', async () => {
    // SIG-354, at the seam `sigil package` uses: its bundle goes into a staging
    // directory under `node_modules/.sigil`, so the `out` the walk excluded was
    // never `dist/`, and an earlier unshaken build there kept all 383 rules.
    // `buildOutDir()` is what the command passes, so it is what is asked here;
    // that the command passes it is `package-wiring.test.ts`'s, and both run
    // where no compiler is installed
    const root = linkedFixture(resolve(__dirname, '../fixtures/styled'), 'sigil-stage-evidence-');
    const found = discoverApp(root);
    const tree = resolveCommandTree(join(root, 'src', 'commands'));
    const outputs = [buildOutDir(root, readSigilConfig(root))];
    const staging = (n: number) => join(root, WORK_DIR, `${n}-package`);

    const clean = await bundleApp({
      app: found,
      binName: 'styled',
      out: staging(1),
      outputs,
      tree,
    });

    await bundleApp({ app: found, binName: 'styled', out: join(root, 'dist'), shake: false, tree });
    const stale = await bundleApp({
      app: found,
      binName: 'styled',
      out: staging(2),
      outputs,
      tree,
    });

    expect(clean.styles?.kept).toBeLessThan(383);
    expect(stale.styles).toStrictEqual(clean.styles);
  }, 60_000);
});
