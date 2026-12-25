/**
 * `sigil package`: the build, and then a binary that needs no runtime installed.
 *
 * `sigil build` produces an app that still needs Node or Bun on the machine
 * that runs it. This is the step after it, and it is the whole of what oclif's
 * installers buy: one file somebody downloads and runs.
 *
 * It is `build` plus a compile step rather than a command of its own pass --
 * the same `_inspect.ts` read, the same refusal to package an app that does not
 * check out, the same bundle -- because two commands that disagree about what a
 * valid app is would be the worse half of this feature.
 *
 * ## The runtime is the app's decision, so it has to be made
 *
 * There is no default. Picking one silently would decide what every user's app
 * runs on, which is a bigger decision than packaging and not one to infer from
 * what happens to be installed. `"package": { "runtime": ... }` in `sigil.json`
 * is how an app says it once; `--runtime` is how an invocation says it.
 *
 * With neither, somebody at a terminal is **asked**, and a caller with nobody
 * to ask gets an error naming both runtimes and what each costs. Those are the
 * same decision reached two ways rather than two policies: the question is
 * always the app's to answer, and a prompt is simply the form it takes when
 * there is a person there.
 *
 * What that trade is, measured, is in AGENTS.md. The short version: Bun is
 * faster to start, smaller and cross-compiles to every target from one host,
 * and the app then runs on Bun. Node runs the app on what its `engines`
 * already names, and costs a flat CommonJS bundle and a per-platform build.
 * Either way a macOS binary is signed, ad-hoc unless `--sign` names an
 * identity (`signsOn()` in `build/compile.ts`).
 */

import { targetLibc } from '../build/addons.ts';
import {
  assertAot,
  assertAotTargets,
  assertAotVersion,
  assertCompilable,
  assertToolchain,
  assertUpdateCheckDeclared,
  bakedUpdateCheck,
  BUN_BYTECODE_FROM,
  bundleApp,
  bunTargetRuntime,
  bunVersion,
  canBytecode,
  holding,
  readSchemaUpdateCheck,
  updateCheckVerdict,
  compileWithBun,
  compileWithNode,
  type CompileResult,
  displayPath,
  hostTarget,
  isHostTarget,
  isIdentity,
  label,
  NODE_BUILD_SEA,
  outputName,
  parseTarget,
  type InlinedPackage,
  type ResolvedTree,
  type Runtime,
  RUNTIMES,
  type Target,
  assertAddonsFit,
  canBuildSea,
  choices,
  hash,
  inlinedDirectories,
  installed,
  WORK_DIR,
  latest,
  local,
  parseSpec,
  resolve,
  type BundleResult,
  compileCacheIgnored,
  checkSettled,
  readDeclaredFeatures,
  readSettled,
  schemaModule,
  settledNote,
  settledOut,
  type Diagnostic,
  DiagnosticError,
  type Lease,
  type Spec,
  fetchNote,
} from '../build/index.ts';
import {
  addonLabel,
  addonsFor,
  assertPlatformPackages,
  bunPrelude,
  dependencyTree,
  embedsFor,
  nodeAssets,
  type Embed,
  type TreePackage,
  uncarriedPackages,
} from '../build/native-packages.ts';
import { CONFIG_FILE, readSigilConfig } from '../config.ts';
import { isQuiet, reportLevel, writeSummary } from '../report.ts';
import { word } from '../shell.ts';
import {
  appRuns,
  assertCleanable,
  assertNoBundledModule,
  binName,
  buildReads,
  addCounts,
  bundleFailure,
  clean,
  commandsFound,
  configFile,
  buildOutDir,
  checkReport,
  type CheckReport,
  createNotes,
  emptyShakeNotes,
  escaped,
  externalUnder,
  failure,
  inspect,
  type Inspection,
  NATIVE_ADDONS_GUIDE,
  namePackages,
  type Notes,
  reportDiagnostics,
  reportMore,
  resolveOut,
  SIGIL_JSON_GUIDE,
  tally,
  unparsedNotes,
  utilityRules,
} from './_inspect.ts';
import { command, type AnyCommand, CLIError } from '@ttylabs/sigil';
import { PromptError, select, textPrompt } from '@ttylabs/sigil/components/prompt';
import { table } from '@ttylabs/sigil/components/table';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { canReadKeys } from '@ttylabs/sigil/input';
import { ADDON_MANIFEST } from '@ttylabs/sigil/internal/addon';
import { writeOut } from '@ttylabs/sigil/output';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

/** One binary that was produced, as the summary and the table read it. */
type Built = CompileResult & { readonly file: string; readonly target: Target };

/**
 * Where the binaries go when nobody says otherwise.
 *
 * **Not** `dist`, which is where a build goes, and the two sharing it was a
 * defect rather than a tidy default: `clean()` empties the directory, so
 * `sigil build` followed by `sigil package` destroyed the build output and
 * `sigil package` followed by `sigil build` destroyed an 89 MB binary --
 * measured, in both orders. `pnpm build && pnpm package` lost something
 * whichever way round it ran.
 *
 * `dist` is also what `files` in a manifest usually publishes, so a binary
 * sitting there is one `npm publish` away from being shipped.
 *
 * `release` rather than `out`, because it says what the contents are -- the
 * artifacts you attach to a release -- and cannot be read as a source or build
 * directory. It also avoids `--out out`.
 */
const DEFAULT_OUT = 'release';

/** See `check.ts` for why this is annotated, and why `AnyCommand`. */
const pkg: AnyCommand = command({
  args: [{ desc: "The app's root, defaulting to the working directory", name: '[dir]' }],
  desc: 'Build an app and compile it into a single executable',
  // see `build.ts`: the pointer is written here, since the reference pages are generated from it
  examples: [
    {
      label: 'Make a binary for this machine, with Bun inside',
      text: 'sigil package --runtime bun',
    },
    { label: 'Make one with Node.js inside', text: 'sigil package --runtime node' },
    {
      label: 'Make a release for three platforms from one machine',
      text: 'sigil package --runtime bun --target darwin-arm64 --target linux-x64 --target windows-x64',
    },
    {
      label: `package.runtime, package.target and package.out in sigil.json stand in for the flags; every key is in the guide (${SIGIL_JSON_GUIDE})`,
      text: 'sigil package',
    },
    {
      label: `Package for another platform; a package with a native addon needs that platform's addon installed first (${NATIVE_ADDONS_GUIDE})`,
      text: 'sigil package --runtime bun --target linux-x64',
    },
  ],
  // `--json` and `--format`, over what `run()` returns (SIG-1286)
  format: true,
  options: {
    '--aot': {
      desc: "(Experimental) Compile ahead of time with Bun's bun compile: host platform only, Bun 1.5.0 or newer",
    },
    '--commands [dir]': {
      desc: "The app's command directory, when its entry does not say",
    },
    '--entry [file]': {
      desc: "The module declaring the app's schema, when the conventions find the wrong one",
    },
    '--external [pkg]': {
      desc: 'A package to import rather than inline, for one carrying a native binding',
      multiple: true,
    },
    '--features [list]': {
      desc: 'Settle features in the binary, as in newDeploy,-legacyAuth; over sigil.json, name by name',
      multiple: true,
    },
    '--name [name]': {
      desc: 'What the binary is called. Defaults to the name in package.json',
    },
    '--no-clean': {
      desc: 'Keep what is already in the output directory',
    },
    '--no-shake': {
      desc: 'Keep every utility rule, rather than only the ones the source can name',
    },
    '--out [dir]': {
      default: DEFAULT_OUT,
      desc: 'Where the binaries go, relative to the app. Not where the build goes',
    },
    '--runtime [runtime]': {
      desc: 'Which runtime the binary embeds, as bun or node, optionally bun@1.3.14. There is no default: it asks at a terminal and stops anywhere else, unless sigil.json names one',
    },
    '--sign [identity]': {
      desc: 'A codesigning identity for macOS. Ad-hoc by default, which is what makes it run',
    },
    '--target [target]': {
      desc: 'A <platform>-<arch> to build for, repeatable. Defaults to this machine',
      multiple: true,
    },
  },

  async run({ argv, format }) {
    // the one place that asks, as `build.ts` records: with a format selected stdout is the
    // serializer's, so what is drawn here is carried by the report instead (SIG-1286)
    const data = format !== undefined;
    const notes = createNotes();

    const found = inspect({
      commands: argv.commands as string | undefined,
      cwd: String(argv.dir ?? '.'),
      entry: argv.entry as string | undefined,
    });

    let counts = data ? tally(found.diagnostics) : reportDiagnostics(found);
    if (counts.fatal) {
      if (data) {
        return packageReport(found, notes.said);
      }
      throw failure(found, counts);
    }

    // what was found after the read, written and counted with the rest, and carried by the
    // report when a format owns the output -- the way `build.ts` does it
    const later: Diagnostic[] = [];
    const learn = (more: readonly Diagnostic[]): void => {
      later.push(...more);
      counts = data ? addCounts(counts, more) : reportMore(found, more, counts);
    };

    // a flag beats the file, which beats the default, for the reasons
    // `build.ts` writes out at length -- including the imprecision a declared
    // flag carries, which is why `--out` is compared against its default
    // rather than read for absence
    const sigilConfig = readSigilConfig(found.app.root);
    const config = sigilConfig.package ?? {};
    const build = sigilConfig.build ?? {};

    // before the runtime is asked for, so a typo in a name is refused before a picker is shown or a
    // listing fetched, and not on the run after `--runtime` was answered
    // what this build settles (SIG-1367), read and checked exactly as `sigil build` does: the file,
    // with the flag over it name by name, and an undeclared name an error
    const settled = readSettled(sigilConfig.features, argv.features as string[] | undefined);
    learn(
      checkSettled(settled, () => readDeclaredFeatures(found.app), {
        config: configFile(found.app.root),
        schema: schemaModule(found.app.entry),
      })
    );
    if (counts.fatal) {
      if (data) {
        return packageReport(found, notes.said, later);
      }
      throw failure(found, counts);
    }

    const targets = chooseTargets(argv.target as string[] | undefined, config.target);

    // a flag turns it on and so does the file, and nothing on the command line turns off
    // `"aot": true`: a flag that is declared always has a value, so its absence cannot be told from
    // `--aot=false` (see `--no-shake`)
    const aot = argv.aot === true || config.aot === true;

    // before the runtime is asked for, for `readSettled()`'s reason: a set that cannot be built is
    // refused before a picker is drawn or a listing fetched. It needs no runtime to know
    if (aot) {
      assertAotTargets(targets);
    }

    const spec = await chooseRuntime(
      argv.runtime as string | undefined,
      config.runtime,
      targets[0] as Target,
      data
    );
    const runtime = spec.runtime;

    // before anything is fetched, for `assertCompilable()`'s reason: a runtime or a pinned Bun that
    // rules AOT out is known from what was typed. The targets were asked above, and are asked again
    // here because the runtime half is the one that can only be asked now
    if (aot) {
      assertAot(runtime, targets);

      if (spec.version !== undefined) {
        assertAotVersion(spec.version);
      }
    }

    // said when the answer came from the **file**, and only then. A flag is the
    // caller's own immediate act and needs no echo; an answered prompt is on
    // screen already. What was invisible is a `sigil.json` deciding this
    // silently -- asked twice as "why doesn't it prompt me?", which is the
    // question a line of output answers once and a doc page never does.
    if (argv.runtime === undefined && config.runtime !== undefined) {
      notes.say(runtimeNote(config.runtime, data));
    }
    const external = (argv.external as string[] | undefined) ?? build.external ?? [];

    // a setting only `sigil build` can honor, said once and not refused: `sigil.json` is one file
    // for both commands (SIG-1354)
    if (sigilConfig.compileCache) {
      learn([compileCacheIgnored(configFile(found.app.root), 'package')]);
    }

    const out = resolveOut(
      found.app.root,
      // `package.out` only, never `build.out`: falling back to the build's
      // destination is what put the binaries in `dist` beside the bundle they
      // were made from, which is the whole of what this default moved away from
      String(argv.out === DEFAULT_OUT ? (config.out ?? DEFAULT_OUT) : argv.out)
    );

    // before the bundle, because every one of these is knowable without
    // reading a byte of the app and none of them gets better for having a
    // type-check and a bundle run first. The same rule `--bin` beside a routed
    // directory follows: a failure the build can see coming is a build error
    const identity = argv.sign as string | undefined;

    assertSelfContained(external);
    assertSignable(identity, targets);
    // before `resolveExec()`, because it needs nothing but the paths and a few
    // stats, and a run doomed by its own `--out` should not fetch a 90 MB
    // runtime first. What lands in `out` is the binaries and nothing else: the
    // bundle goes to the staging directory below
    const name = binName(found, (argv.name as string | undefined) ?? build.name);
    const guard = {
      clean: argv.clean !== false,
      // a directory only the file named has to be inside the app to be emptied
      fromFile:
        argv.out === DEFAULT_OUT && config.out !== undefined ? ('package.out' as const) : undefined,
      reads: buildReads(found),
      root: found.app.root,
      writes: targets.map((target) => outputName(name, target, targets)),
    };
    assertCleanable(out, guard);
    for (const target of targets) {
      assertCompilable(runtime, target);
    }
    assertToolchain(runtime, targets, identity);

    // the executable that will do the work, fetched if this machine has not got
    // it. After the pre-flight, because downloading 100 MB for a package that
    // was going to be refused is the one order that wastes the user's time, and
    // before `clean()`, so a failed download leaves the output directory alone
    //
    // Both fetches write under the runtime cache, whose root is `XDG_CACHE_HOME`'s,
    // and a file system error names the path it failed on: escaped on the way
    // out, as the bundle's are (SIG-510)
    const exec = await resolveExec(spec, targets[0] as Target, notes).catch((error: unknown) => {
      throw quoting(error);
    });

    // the runtime inside each Bun binary for a platform other than this one,
    // fetched and checked here for the reason `exec` is: after the pre-flight
    // and before `clean()`. Bun would otherwise download it itself while
    // compiling and embed whatever it got -- see `bunTargetRuntime()`
    //
    // The bundler's version is read here too, once for the run and before either use of it:
    // it is what the runtime for another platform is fetched at, and what says whether bytecode
    // can be asked for (SIG-1388)
    const bundler = await bundlerVersion(runtime, exec, targets).catch((error: unknown) => {
      throw quoting(error);
    });
    const embeds = await resolveEmbeds(runtime, exec, targets, bundler, notes).catch(
      (error: unknown) => {
        throw quoting(error);
      }
    );

    // what `bun` is, which only an unpinned one leaves open: a pinned version was asked above, and a
    // `bun` on PATH is whatever it is. Before the bundle, which takes seconds, and before the output
    // is emptied, so a refusal leaves the previous release as it was
    if (aot) {
      assertAotVersion(
        bundler,
        bundler === undefined ? exec.path : `${exec.path} (Bun ${bundler})`
      );
    }

    // an ahead-of-time binary has no bytecode, so there is nothing to say it is missing
    if (runtime === 'bun' && !aot && !canBytecode(bundler)) {
      notes.say(bytecodeNote(bundler));
    }

    // the bundle is an intermediate, so it does not land beside the binaries.
    // Under `node_modules/.sigil/`, which is where `writeEntry()` already puts
    // the generated entry -- a convention this repo has rather than a temp
    // directory dance invented here. Kept rather than removed afterwards,
    // because "what was actually embedded" is the first thing anybody debugging
    // a packaged binary wants.
    // Keyed by the **resolved output**, not by the app and the name, which is
    // the rule `entryLocation()` already follows one file along and for the
    // same reason: two packages of one app at once otherwise share one scratch
    // directory and overwrite each other's bundle. Found immediately -- two
    // test files packaging one fixture collided, and each passed alone while
    // one failed in the suite.
    //
    // Removed on the way out, which is also `entryLocation()`'s rule and was
    // the second thing this got wrong. It was kept at first, on the reading
    // that "what was actually embedded" is worth having -- and a hash per
    // output means one directory per distinct `--out` anybody ever uses, so
    // they accumulate forever: **51** of them had piled up in one test fixture
    // before anybody looked. If you want the bundle, `sigil build` writes one.
    const staging = join(found.app.root, WORK_DIR, `${hash(out)}-package`);

    // and the staging directory, always: it is this command's own scratch space
    // rather than anything the user asked to keep, so a stale chunk from a
    // previous run has no business surviving into the next binary. `--no-clean`
    // is about the *output*, which is now a different directory entirely.
    // its path is under the app's root, which is the app's to spell, and an
    // `EACCES` from a stale directory quotes it (SIG-560)
    try {
      rmSync(staging, { force: true, recursive: true });
    } catch (error) {
      throw quoting(error);
    }

    // Node embeds one CommonJS script and cannot `import()` at all, so its
    // bundle is a different shape rather than the same one compiled
    // differently -- see `compile.ts`
    // everything from here is bracketed so the staging directory goes whatever
    // happens, which is `entryLocation()`'s rule for the generated entry
    try {
      const result = await bundleApp({
        // the loader is hooked in every binary, whether or not the app has an addon: which targets
        // carry one is only known once the bundle says what it inlined, and a hook with nothing to
        // answer for is one `try` (SIG-1258)
        addonHook: true,
        // a binary can carry a native addon, which a directory of modules cannot (SIG-1246)
        addons: runtime,
        app: found.app,
        binName: name,
        crashes: sigilConfig.crashes,
        defaultLocale: sigilConfig.locale,
        external,
        features: settled.values,
        form: runtime === 'node' ? 'cjs' : 'esm',
        out: staging,
        // the staging directory is under `node_modules`, which the style
        // shake never reads anyway -- so without this the `dist/` an earlier
        // build left was read as source, and its copy of the utility sheet
        // kept every rule it held. Not the binaries' own directory: see
        // `buildOutDir()` for why that would only lose evidence
        outputs: [buildOutDir(found.app.root, sigilConfig)],
        safelist: build.safelist,
        shake: argv.shake !== false && build.shake !== false,
        // a sourcemap is embedded in nothing and read by nobody once the bundle
        // is inside a binary, so it is weight on the way to being discarded
        sourcemap: false,
        tree: { commands: found.commands, diagnostics: [] } satisfies ResolvedTree,
        // compiled: there is no runtime to spawn, because `process.execPath`
        // is about to be this binary. `assertUpdateCheckDeclared()` above has
        // already refused an app that imports the check and has not said
        // what it should look at
        updateCheck: bakedUpdateCheck({
          compiled: true,
          config: sigilConfig,
          packageName: found.app.manifest.name,
        }),
      }).catch((e: unknown) => {
        // a template the bundle refused is a finding about a file, which a report carries
        if (data && e instanceof DiagnosticError) {
          return e;
        }
        throw bundleFailure(found, counts, e);
      });

      if (result instanceof DiagnosticError) {
        return packageReport(found, notes.said, [...later, ...result.diagnostics]);
      }

      // the first moment there is an answer: whether the update check is in
      // the app is a question about the module graph, and there is no graph
      // until now. Before `compileAll()`, which is the expensive half -- a
      // binary written and signed for an app whose update check cannot work
      //
      // what the app's update check needs declared, and what it should be told
      // about, is `updateCheckVerdict()`'s to say rather than this function's,
      // so a test can ask it without a runtime to package with (SIG-676)
      const verdict = updateCheckVerdict(
        sigilConfig,
        result,
        readSchemaUpdateCheck(found.app.entry)
      );
      assertUpdateCheckDeclared(sigilConfig, verdict.declare);
      // a question about the graph too, and refused here for the same reason: before
      // the compile writes a binary that would fail on first use (SIG-1090)
      assertInlinable(result.inlined, runtime);
      // and the addons it carries: whether they are for what is being built, and whether any is
      // left in a package where the bundle could not see it loaded (SIG-1246)
      // what each target's binary carries from the dependency tree, which is every `.node` file of a
      // package that is for it (SIG-1258). The tree starts at the app's manifest and at every package the
      // bundle took code from, since a package the bundler resolved is one the binary needs whether or
      // not a manifest names it
      const tree = dependencyTree(
        found.app.root,
        inlinedDirectories(found.app.root, result.modules)
      );
      const carried = new Map(
        targets.map((target) => [
          label(target),
          embedsFor(
            addonsFor(tree, target, targetLibc(target)),
            result.addons,
            tree,
            target,
            targetLibc(target)
          ),
        ])
      );
      assertAddonsCarried(result, targets, found.app.root, tree, carried, notes);
      // the schema's checker serves the automatic check and a hand-called
      // `check()` reads `sigil.json` (SIG-609), and a checker named through a
      // call may not come back from it (SIG-593, SIG-676)
      notes.say(...verdict.notes.map((note) => [note]));
      const settledSaid = settledNote(settled, settledOut(found.commands, settled.values));
      notes.say(...(settledSaid === undefined ? [] : [[settledSaid]]));
      // after the refusals above, so an app that is not going to be packaged
      // is not also told what its sheet would have cost
      notes.say(...emptyShakeNotes(result.styles), ...unparsedNotes(result.styles, found.app.root));

      // whether `out` holds a module from the graph, before the runtime look
      // (SIG-1193). The look fetches, and this refusal used to live only inside
      // `clean()`, so a runtime lost during the bundle and such an `--out`
      // downloaded -- or failed the download -- instead of refusing. `clean()`
      // asks again as it empties, which is what keeps the removal guarded
      try {
        assertNoBundledModule(out, guard, result.modules);
      } catch (error) {
        throw quoting(error);
      }

      // the runtimes, looked at once more before `out` is emptied (SIG-1190). They were resolved
      // before the bundle, which takes seconds, and one that another build removed since is
      // fetched again here -- where a failure (offline) leaves the previous `out` as it was,
      // rather than inside `compileAll()`, after `clean()`. Nothing is run: `holding()` looks at
      // every lease before its use and the use is empty. What is still after `clean()` is a loss
      // in the milliseconds before the compile and one during it, which `compileAll()` fetches
      // again over an emptied `out`
      try {
        await holding([exec, ...embeds.values()], () => undefined);
      } catch (error) {
        // a file system error names a path under the runtime cache, which is the caller's to spell
        throw quoting(error);
      }

      // emptied only now: after the module refusal and the runtime look, and
      // before the compile writes the first binary. See `clean()`
      try {
        clean(out, guard, result.modules);
      } catch (error) {
        // `rmSync()` quotes the directory it could not empty, which is `--out`
        throw quoting(error);
      }

      // nothing else creates the output directory any more. It used to appear
      // because the bundle was written into it; now the bundle is elsewhere and
      // the first thing to touch it is a compiler writing an `--outfile`, which
      // does not make parents.
      try {
        mkdirSync(out, { recursive: true });
      } catch (error) {
        // `--out` is the caller's, and `ENOTDIR` quotes it
        throw quoting(error);
      }

      const compiled = await compileAll(runtime, {
        aot,
        // what each binary carries, written where the compiler reads it from
        bundler,
        carry: carrying(runtime, staging, result.bin, carried),
        embeds,
        entry: result.bin,
        exec,
        identity,
        name,
        out,
        targets,
      });

      if (!isQuiet()) {
        printBinaries(compiled);
      }

      writeSummary(
        [
          ...appRuns(found.app),
          `${commandsFound(found)} into`,
          `${compiled.length} ${runtime} binar${compiled.length === 1 ? 'y' : 'ies'},`,
          `${displayPath(relative(found.app.root, out) || out)}${
            result.styles || counts.warnings ? ',' : ''
          }`,
          // what `build` says, for its reason: the count is what makes a shake
          // visible, and here is where a sheet kept whole went unseen
          ...(result.styles ? [`${utilityRules(result.styles)}${counts.warnings ? ',' : ''}`] : []),
          ...(counts.warnings
            ? [
                {
                  class: 'cli-warning sigil-warn',
                  text: `${counts.warnings} warning${counts.warnings === 1 ? '' : 's'}`,
                },
              ]
            : []),
        ],
        process.stderr
      );

      if (data) {
        return packageReport(found, notes.said, later, { compiled, out, result, runtime });
      }
    } finally {
      try {
        rmSync(staging, { force: true, recursive: true });
      } catch {
        // swallowed for `entryLocation()`'s reason: a `finally` that throws
        // replaces the error the build was reporting with one about a scratch
        // directory, and what is left behind is removed by the next run's own
        // `rmSync()` above, which does report (SIG-560)
      }
    }
  },
});

export default pkg;

/** What `sigil package` returns, and so what a selected format presents (SIG-1286). */
export interface PackageReport extends CheckReport {
  /** What was written, in the order the targets were named, as the table lists it. */
  readonly binaries: readonly {
    file: string;
    signed: string | null;
    size: number;
    target: string;
  }[];
  /** What the report says besides its diagnostics, in the words a terminal is shown. */
  readonly notes: readonly string[];
  /** Where the binaries went, relative to the app, or `null` when nothing was built. */
  readonly out: string | null;
  /** Which runtime each binary embeds, or `null` when nothing was built. */
  readonly runtime: Runtime | null;
  /** What shaking the utility sheet came to, or `null` when it did not shake. */
  readonly styles: { kept: number; total: number; variants: number } | null;
}

/**
 * What the package produced, as the data `sigil package` returns, on top of what `check` reports.
 *
 * `checkReport()` is the diagnostics and the type check; this adds what `build` adds -- where
 * the output went, and what -- and the two things only a package has, the runtime and each
 * binary's target. Paths are relative to the app and written with forward slashes, a binary's
 * size is its bytes, and `signed` is what the Signed column says (`ad-hoc` or the identity) or
 * `null` where signing is not a thing. `ok` is whether the binaries were written, which is what
 * the exit code says; nothing written is `ok: false` with every other field empty rather than
 * absent.
 *
 * @param found - What reading the app turned up.
 * @param notes - What the run said besides its diagnostics.
 * @param later - What the bundle's refusal added to what the read found.
 * @param built - What was written, or nothing when it did not get that far.
 * @returns The report, with the exit code set when it is not `ok`.
 */
function packageReport(
  found: Inspection,
  notes: readonly string[],
  later: readonly Diagnostic[] = [],
  built?: {
    readonly compiled: readonly Built[];
    readonly out: string;
    readonly result: BundleResult;
    readonly runtime: Runtime;
  }
): PackageReport {
  const report = { ...checkReport(found, later), notes, ok: built !== undefined };

  if (!built) {
    // set beside the report and not thrown: see `check.ts`
    process.exitCode = 1;

    return { ...report, binaries: [], out: null, runtime: null, styles: null };
  }

  const { compiled, out, result, runtime } = built;
  const shown = (file: string): string => displayPath(relative(found.app.root, file) || file);

  return {
    ...report,
    binaries: compiled.map((one) => ({
      file: shown(join(out, one.file)),
      signed: describeSigning(one.signed) || null,
      size: one.size,
      target: label(one.target),
    })),
    out: shown(out),
    runtime,
    styles: result.styles
      ? { kept: result.styles.kept, total: result.styles.total, variants: result.styles.variants }
      : null,
  };
}

/**
 * Refuses an app that has declared it is not self-contained.
 *
 * `external` means "this package must be installed where the app runs" and a
 * single binary means "nothing has to be installed". They are contradictory
 * claims about one app, so an app with externals cannot be packaged and the
 * contradiction is the message.
 *
 * It is a refusal rather than a warning because of what each runtime does with
 * it, found by packaging this toolchain -- which declares three externals,
 * two of them native bindings nothing can inline. Bun fails to compile and
 * says `Could not resolve: "@ttylabs/sigil". Maybe you need to "bun install"?`,
 * which points at the wrong fix. **Node succeeds**: it wrote a 138 MB binary,
 * reported success, and died on the first thing anybody typed with
 * `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: @ttylabs/sigil` --
 * because a SEA's injected `require` resolves builtins and nothing else, so an
 * external is not merely absent, it is unreachable.
 *
 * That is the same failure class as `--external` itself, the JSX gate and the
 * unresolved-import gate: a build that reported success and an executable that
 * dies the first time it is used. Three gates exist for it already and this is
 * the fourth.
 *
 * What an app with a native binding should do is `sigil build` and ship the
 * bundle with its `node_modules`, which is what externals are for. There is no
 * flag to override this: the binary it would produce cannot work.
 *
 * @param external - The packages the build was told to leave as imports.
 * @throws If there are any.
 */
function assertSelfContained(external: readonly string[]): void {
  if (!external.length) {
    return;
  }

  // a package name from `sigil.json` or `--external`, which `main()` prints as
  // it stands
  const named = external.map((pkg) => `"${escapeControls(pkg)}"`).join(', ');

  throw new CLIError(
    `Cannot package an app with external packages: ${named}.\n  An external is the app saying that package must be installed where it runs, and a single binary is the app saying nothing has to be installed -- so the binary could not work. On the node runtime it would be built and reported successfully and then fail on first use, because a single executable cannot resolve anything outside itself.\n  A native addon is carried in the binary, found in the app's dependencies for the target and loaded from the binary when a package requires it, so a package that loads an N-API addon needs no external here -- leave it out. A package that looks for its addon on disk through a loader other than node-gyp-build or bindings cannot work that way, and is a "sigil build" plus its node_modules rather than a binary.`
  );
}

/**
 * Refuses what a binary cannot carry for a target, and says what it carries but cannot load
 * (SIG-1246, SIG-1258).
 *
 * A target whose platform package is not installed is refused first, naming the package and how to
 * install it -- that is a check of `package.json` and not of the bundler, which does not report an
 * unresolved `require()` inside a `try`. Then an addon the bundle reaches for another platform than
 * a target is refused naming both, unless the package is one every module importing it lists in
 * `optionalDependencies` (`fsevents`), which is a warning. And a package that looks for its addon on
 * disk before it requires it through a loader other than `node-gyp-build` and `bindings` (which the
 * bundle answers from the binary) is a warning too: the binary carries the file and answers a
 * `require()` of it, but a directory listing has nothing to answer, so such a package falls back to
 * whatever it does when it finds none. An app that packaged and ran before has to go on doing so, so
 * this is not a refusal.
 *
 * @param result - What the bundle came to.
 * @param targets - What is being built.
 * @param root - The app's root.
 * @param said - Where the warnings go.
 * @throws If a loader has no addon for a target and its package is not an optional one.
 */
function assertAddonsCarried(
  result: Pick<BundleResult, 'addons' | 'answered' | 'modules'>,
  targets: readonly Target[],
  root: string,
  tree: readonly TreePackage[],
  carried: ReadonlyMap<string, readonly Embed[]>,
  said: Notes
): void {
  const inlined = inlinedDirectories(root, result.modules).map((dir) => realpathOf(dir));
  const notes: string[] = [];
  const answered = new Set(result.answered);

  // a platform package that is not installed, which is the one thing a binary cannot recover from
  for (const target of targets) {
    const libc = targetLibc(target);

    notes.push(...assertPlatformPackages(tree, new Set(inlined), target, libc));
    notes.push(
      ...uncarriedPackages(tree, new Set(inlined), carried.get(label(target)) ?? [], target, libc)
    );
  }

  notes.push(...assertAddonsFit(result.addons, targets));

  // what a loader that looks for its file on disk cannot find: a package the bundle inlined, whose
  // addon the binary carries and the bundle never reaches by a path it can see
  const probing = result.modules.some((module) => {
    const path = module.split(sep).join('/');
    return PROBING.some((name) => path.includes(`/node_modules/${name}/`));
  });

  if (probing) {
    const reached = new Set(result.addons.map((addon) => realpathOf(addon.file)));
    const seen = new Set<string>();
    const unreached = [...carried.values()].flat().filter((one) => {
      // `file` may be a path through a link (SIG-1483)
      const fresh = !reached.has(realpathOf(one.file)) && !seen.has(one.file);
      seen.add(one.file);
      return (
        fresh &&
        !answered.has(one.package) &&
        PROBED.test(one.path) &&
        inlined.some((dir) => one.file.startsWith(`${dir}${sep}`))
      );
    });
    const first = unreached[0];

    if (first) {
      const files = unreached.map((one) => addonLabel(one));
      const shown = files.slice(0, 3).join(', ');

      notes.push(
        `${escapeControls(first.package)} holds a native addon file the bundle does not reach -- ${shown}${files.length > 3 ? `, and ${files.length - 3} more` : ''}. The binary carries it, and a require() of its path is answered from the binary. But the bundle holds a loader that looks for the file on disk first (${PROBING.join(', ')}), and a binary has no directory to find it in, so if that is how the package loads it the load fails and whatever fallback the package has is what runs.`
      );
    }
  }

  said.say(...notes.map((note) => [note]));
}

/**
 * The directories a loader that looks for its addon on disk looks in, under a package: what
 * `node-gyp-build` reads (`prebuilds/`, `build/Release`) and what `bindings` tries after them.
 */
const PROBED =
  /^(?:prebuilds|build\/(?:Release|Debug)|out\/(?:Release|Debug)|Release|Debug|compiled|addon-build|lib\/binding)\//;

/**
 * The packages that look for an addon in a directory, which no module hook can answer for.
 * `node-gyp-build` and `bindings` are not among them: they are replaced by a module that answers
 * from the binary (SIG-1258).
 */
const PROBING = ['node-gyp-build-optional-packages', 'prebuild-install', '@mapbox/node-pre-gyp'];

/** A path with its symlinks resolved, or as it was when it cannot be. */
function realpathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * What each target's compile is given to carry (SIG-1258): the assets a Node single executable
 * embeds, or the entry a Bun compile starts from.
 *
 * Node's `assets` are the addon files and a manifest the binary reads back; the bundle is the one
 * script. Bun embeds what a module imports, so a target with addons gets an entry of its own that
 * imports a prelude -- which imports the files and registers the list -- before the bundle.
 *
 * @param runtime - Which runtime the binary embeds.
 * @param staging - The directory the bundle is in, which is where these are written.
 * @param bin - The bundle's entry.
 * @param carried - What each target carries.
 * @returns What to pass to the compile of each target, by label.
 */
function carrying(
  runtime: Runtime,
  staging: string,
  bin: string,
  carried: ReadonlyMap<string, readonly Embed[]>
): ReadonlyMap<string, { readonly assets: Record<string, string>; readonly entry: string }> {
  const out = new Map<string, { assets: Record<string, string>; entry: string }>();

  for (const [name, embeds] of carried) {
    if (!embeds.length) {
      out.set(name, { assets: {}, entry: bin });
      continue;
    }

    if (runtime === 'node') {
      const { assets, manifest } = nodeAssets(embeds);
      const file = join(staging, `addons.${name}.json`);

      writeFileSync(file, manifest);
      out.set(name, { assets: { ...assets, [ADDON_MANIFEST]: file }, entry: bin });
      continue;
    }

    const prelude = join(staging, `addons.${name}.mjs`);
    const entry = join(staging, `entry.${name}.mjs`);

    writeFileSync(prelude, bunPrelude(embeds));
    // two modules rather than one, because imports are hoisted: the prelude has to have run when the
    // bundle's first line does
    writeFileSync(
      entry,
      `import ${JSON.stringify(`./${basename(prelude)}`)};\nimport ${JSON.stringify(`./${basename(bin)}`)};\n`
    );
    out.set(name, { assets: {}, entry });
  }

  return out;
}

/**
 * Refuses a binary whose runtime an inlined package says it cannot be inlined
 * under (SIG-1090).
 *
 * `@ttylabs/pty` reaches node-pty through `createRequire()` under Node, and a
 * single executable's `require` resolves builtins and nothing else -- so a
 * `--runtime node` binary was written, reported, and failed on its first
 * `spawn()`, the shape `assertSelfContained()` records. Under Bun the package
 * uses Bun's own pty and loads nothing, which is why it names only `node` and
 * why `--runtime bun` takes it inlined. No external can rescue it, since a binary
 * refuses those too, so the way out is the other runtime or `sigil build`.
 *
 * @param inlined - What the bundle inlined.
 * @param runtime - The runtime the binary embeds.
 * @throws If an inlined package names it.
 */
function assertInlinable(inlined: readonly InlinedPackage[], runtime: Runtime): void {
  const names = externalUnder(inlined, runtime);
  if (!names.length) {
    return;
  }
  const one = names.length === 1;
  const others = RUNTIMES.filter(
    (other) => other !== runtime && !inlined.some((pkg) => pkg.externalOn?.includes(other))
  );
  const name = runtime === 'node' ? 'Node' : 'Bun';

  throw new CLIError(
    `Cannot package ${namePackages(names)} into a ${runtime} binary: under ${name} ${one ? 'it loads' : 'they load'} a module at run time from where ${one ? 'it is' : 'they are'} installed, and a single executable cannot reach anything outside itself.\n  ${
      others.length
        ? `Package with ${others.map((other) => `--runtime ${other}`).join(' or ')}, or ship`
        : 'Ship'
    } what "sigil build" writes with ${names.map((pkg) => `--external ${escapeControls(word(pkg))}`).join(' ')} and its node_modules.`
  );
}

/**
 * Which runtime to embed.
 *
 * There is deliberately no default, and the error is the feature: a runtime
 * decides what the app runs on, so inferring one from what happens to be
 * installed would answer a question about the app with a fact about the
 * builder's laptop. The message carries the trade rather than only the names,
 * because "pick one" without saying what differs is a question asked twice.
 *
 * @param flag - What `--runtime` said.
 * @param declared - What `sigil.json` said.
 * @param target - What is being built, for naming Bun's cached runtimes.
 * @param data - Whether a format was selected, which is never asked.
 * @returns The runtime.
 * @throws If neither named one, and nobody is to be asked: a format was selected, or
 *   there is no terminal.
 */
async function chooseRuntime(
  flag: string | undefined,
  declared: string | undefined,
  target: Target,
  data: boolean
): Promise<Spec> {
  const named = flag ?? declared;

  if (named) {
    return parseSpec(named);
  }

  // a format means nobody is asked, at a terminal as anywhere else (SIG-1294): a format is
  // a request for one document on stdout, which a picker drawn over it is not, and the
  // caller that chooses one is a script or an agent that cannot answer. The question is
  // left to the person who left the format off
  if (data) {
    throw required(true);
  }

  return askRuntime(target);
}

/**
 * Asks which runtime and version to embed, where there is somebody to ask.
 *
 * One picker for both halves, because it is one choice. It offers **both**
 * runtimes whatever is installed, which is the whole point of being able to
 * fetch one -- an author with no Bun can still ship a Bun binary, and refusing
 * to offer it would be refusing on a fact about the laptop rather than about
 * the app.
 *
 * That was the bug this replaced. `sigil new` pinned `"runtime": "bun"` into
 * `sigil.json`, so the question arrived already answered, the picker never
 * fired, and a machine without Bun got `bun is not installed` for an app whose
 * author had never been asked. The scaffold stopped writing it; the question
 * stays open until somebody answers it.
 *
 * The TTY rule is still not spelled here, for the reason it never was: a copy
 * of it is a copy that can disagree with the prompt's. What changed is that it
 * is *asked*, of `canReadKeys()` -- the definition `select()` itself uses --
 * before the listings are fetched rather than after. The picker lists both
 * runtimes' releases off npm and nodejs.org, so leaving the question to
 * `select()` meant a CI job reached both registries, and waited on each one's
 * timeout when offline, for a list it threw away to print `--runtime is
 * required` (SIG-304). `select()` refusing is still translated the same way,
 * since the two cannot disagree; an aborted prompt travels untouched.
 *
 * @param target - What is being built, for naming Bun's cached runtimes.
 * @returns The runtime and version to embed.
 * @throws If there is nobody to ask.
 */
async function askRuntime(target: Target): Promise<Spec> {
  if (!canReadKeys()) {
    throw required();
  }

  const [bunReleases, nodeReleases] = await Promise.all([latest('bun'), latest('node')]);
  const rows = choices(
    { bun: local('bun', target), node: local('node', target) },
    { bun: bunReleases, node: nodeReleases }
  );

  let picked: string;

  try {
    picked = (await select({
      choices: rows.map((row) => ({ label: row.label, value: row.value })),
      message: 'Which runtime should the binary embed?',
    })) as string;
  } catch (e) {
    if (e instanceof PromptError && !e.aborted) {
      throw required();
    }

    throw e;
  }

  if (!picked.startsWith('custom:')) {
    return parseSpec(picked);
  }

  // the escape hatch: a picker offering the newest of each line cannot express
  // "the exact version our other service pins", which is the ordinary reason to
  // care about a version at all
  const runtime = picked.slice('custom:'.length);
  const typed = await textPrompt({
    message: `Which ${runtime} version?`,
    placeholder: runtime === 'bun' ? '1.3.14' : '26.12.1',
  });

  return parseSpec(`${runtime}@${String(typed).trim()}`);
}

/**
 * The executable that will compile, fetched into sigil's cache if need be.
 *
 * A bare `bun` or `node` resolves to whatever is installed, which is the
 * ordinary case and costs nothing. A pinned version resolves to that version,
 * from `PATH` or either cache, and is downloaded only if it is nowhere.
 *
 * It always names one, and that is the fix for a defect rather than tidiness.
 * It used to answer `undefined` for an unpinned run, meaning "whatever the host
 * has", which the compile functions default to -- and for Node those are two
 * different binaries: the check below reads `installed('node')`, which is the
 * `node` on `PATH`, while `compileSea()`'s fallback is `process.execPath`,
 * whatever is running sigil. So the node that passed the check was not the node
 * that compiled. Measured both ways round: sigil on Node 24 with Node 26 first
 * on `PATH` passed the check and was then refused by `assertBuildSea()` with
 * `Node 25.5 or newer is needed` -- the very refusal fetch-on-demand exists to
 * remove -- and under `bun --bun` it is refused as `.../bun is 1.x`, while Node
 * 24 on `PATH` under a sigil on 26 downloaded a runtime it was already running.
 *
 * Naming the checked executable also makes a bare runtime agree with its pinned
 * spelling: `--runtime node@<whatever PATH has>` resolves through `local()` to
 * that same path, so the two forms of one instruction no longer compile with two
 * different binaries.
 *
 * What is deliberately not done is offering `process.execPath` as a candidate
 * when `PATH` has no `node`. Such a run downloads, exactly as it did before, and
 * the reason to leave it is that `installed()` and `local()` are what the picker
 * lists: a resolution reaching for a runtime the picker never offered is the same
 * disagreement this fixes, pointing the other way.
 *
 * @param spec - The runtime and any version.
 * @param target - What is being built, for naming Bun's cached runtimes.
 * @param notes - Where to say that a runtime is being fetched.
 * @returns The executable to compile with.
 */
async function resolveExec(spec: Spec, target: Target, notes: Notes): Promise<Lease> {
  if (spec.version !== undefined) {
    return fetchIfAbsent(spec.runtime, spec.version, target, notes);
  }

  // no version named, so the host's is the one to use -- if it can do the job.
  // For Bun that is simply "is there one"; for Node it is also whether it is
  // new enough to build a single executable, which is the symmetric case and
  // equally worth fetching past: somebody on Node 24 who says `--runtime node`
  // should get a working binary, not a lecture about 25.5.
  const here = installed(spec.runtime);

  // `here.path` is asked in the **condition** rather than only used in the body,
  // which is the shape of the fix: the executable that is checked is the one
  // that is returned, so the two cannot come apart again. It is always set for
  // something found on `PATH`; the type permits its absence because a version
  // the registry offered is a `Found` too.
  if (here?.path && (spec.runtime === 'bun' || canBuildSea(here.version))) {
    const path = here.path;

    // not sigil's to fetch again: it is the one this machine has, and `holding()` never calls this
    return { again: async () => path, name: `${spec.runtime} ${here.version}`, path };
  }

  // nothing usable here, so pick the newest the registry offers. This is the
  // reported bug's real fix: a missing runtime is a thing to resolve, not to
  // refuse -- `bun is not installed` was an error about the machine for an
  // instruction that was about the app.
  const offered = (await latest(spec.runtime)).filter(
    (one) => spec.runtime === 'bun' || canBuildSea(one.version)
  );
  const newest = offered[0]?.version;

  if (!newest) {
    throw new CLIError(
      `${spec.runtime} is not installed${here ? ` in a version that can package itself -- this is ${escapeControls(here.version)}` : ''}, and the list of available versions could not be fetched.\n  Pin one with --runtime ${spec.runtime}@<version> and sigil will download it, or install ${spec.runtime} and run this again.`
    );
  }

  return fetchIfAbsent(spec.runtime, newest, target, notes);
}

/**
 * The executable for a version, downloaded into sigil's cache if need be.
 *
 * @param runtime - Which runtime.
 * @param version - The version to use.
 * @param target - What is being built.
 * @param notes - Where to say that it is being fetched.
 * @returns The executable, with what resolves it again if another build removes it (SIG-1156).
 */
async function fetchIfAbsent(
  runtime: Runtime,
  version: string,
  target: Target,
  notes: Notes
): Promise<Lease> {
  const again = (): Promise<string> =>
    resolve(runtime, version, target, (which, discarded, left) => {
      // said rather than left silent: fetching a runtime is tens of megabytes and
      // several seconds, and a build that appears to hang is worse than a slow one.
      // A copy that was not used says so, and whether it could be removed, because "not on this machine" is
      // untrue of it and the next question is where it went
      notes.say([fetchNote(runtime, which, discarded, undefined, left)]);
    });

  return { again, name: `${runtime} ${version}`, path: await again() };
}

/**
 * The note that `sigil.json` chose the runtime: what chose it, and how to choose another.
 *
 * One sentence for both forms, because the text form is the only one that can end it with
 * "to be asked" -- a run with a format is never asked, so under one that clause would promise a
 * question the format refuses (SIG-1300).
 *
 * @param runtime - What `package.runtime` says.
 * @param data - Whether a format was selected, which is never asked.
 * @returns The note's lines.
 */
function runtimeNote(runtime: string, data: boolean): string[] {
  return [
    `Using ${runtime} from ${CONFIG_FILE}.`,
    `Pass --runtime to override${data ? '.' : ', or remove "package.runtime" to be asked.'}`,
  ];
}

/**
 * The message for a caller that cannot be asked.
 *
 * @param data - Whether a format was selected, which is a caller that is not asked either.
 * @returns The error.
 */
function required(data = false): Error {
  // the version floor is read from the constant rather than spelled, because
  // this is the message somebody reads while *deciding* and the one they would
  // check it against is `assertBuildSea()`'s. And "almost every target" rather
  // than "every target": `windows-arm64` is exactly the one Bun has no runtime
  // for, so the sentence used to contradict the error a user gets the moment
  // they act on it
  const [major, minor] = NODE_BUILD_SEA;

  return new CLIError(
    `--runtime is required where there is nobody to ask: a packaged binary embeds a runtime, and which one decides what the app runs on.\n  --runtime bun starts faster, is a smaller binary, cross-compiles to almost every target from one machine, and runs the app on Bun.\n  --runtime node runs the app on what its "engines" already names, builds only for the machine it runs on, and needs Node ${major}.${minor} or newer.\n  A version can be pinned -- bun@1.3.14, node@${major}.${minor}.0 -- and is fetched if this machine has not got it.\n  Declare it once as "package": { "runtime": ... } in sigil.json, or run this at a terminal${data ? ' without --json or --format' : ''} and it will ask.`
  );
}

/**
 * What to build for, defaulting to this machine.
 *
 * Deduplicated by label rather than by object, since two spellings of one
 * target would otherwise compile twice to one path -- the second overwriting
 * the first, reported as two binaries.
 *
 * @param flag - What `--target` said.
 * @param declared - What `sigil.json` said.
 * @returns The targets, in the order they were named.
 * @throws If one of them is not a target.
 */
function chooseTargets(
  flag: readonly string[] | undefined,
  declared: readonly string[] | undefined
): Target[] {
  const named = flag ?? declared;

  if (!named?.length) {
    return [hostTarget()];
  }

  const seen = new Set<string>();
  return named
    .map((text) => parseTarget(text))
    .filter((target) => {
      const key = label(target);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}

/**
 * Compiles for one target with the chosen runtime.
 *
 * @param runtime - Which runtime to embed.
 * @param options - What to compile and where it goes.
 * @returns What was produced.
 */
function assertSignable(identity: string | undefined, targets: readonly Target[]): void {
  if (identity === undefined) {
    return;
  }

  // `--sign=` is how a value gets deliberately emptied, and an empty identity
  // is not one -- it reached `codesign` as `: no identity found` after the
  // bundle and the compile had both run, which is the rule above with a hole
  // the size of one string
  if (!isIdentity(identity)) {
    throw new CLIError(
      `--sign was given an empty identity. Name a codesigning identity, or drop the flag -- "" is not one, and the only thing it can produce is a codesign failure after the binary has been built.`
    );
  }

  if (targets.some((target) => target.platform === 'darwin')) {
    return;
  }

  throw new CLIError(
    `--sign names a codesigning identity, which only applies to a macOS binary, and none of the targets is one: ${targets.map((target) => label(target)).join(', ')}.\n  Drop --sign, or add a darwin target.`
  );
}

/**
 * The verified runtime for every Bun target that is not this machine's.
 *
 * Which targets are those is `isHostTarget()`'s to say: the host's own is
 * embedded from `exec` itself, which is what the SIG-411 checks already cover.
 * Node never has one, because its `--build-sea` embeds the node that ran it.
 *
 * Also where a Bun bundler too old to keep a binary out of its working directory is
 * refused, for every Bun run and not only those with a cross target (SIG-1387).
 *
 * @param runtime - Which runtime is being embedded.
 * @param exec - The `bun` that does the bundling.
 * @param targets - What is being built.
 * @param version - The bundler's, which is the version of every runtime fetched.
 * @param notes - Where to say that a runtime is being fetched.
 * @returns The runtime to embed, by target label, each with what resolves it again (SIG-1156).
 * @throws If one could not be fetched or did not match what npm publishes.
 */
async function resolveEmbeds(
  runtime: Runtime,
  exec: Lease,
  targets: readonly Target[],
  version: string | undefined,
  notes: Notes
): Promise<Map<string, Lease>> {
  const embeds = new Map<string, Lease>();

  if (runtime !== 'bun') {
    return embeds;
  }

  // read once for the run by the caller, which asks it of every Bun run and refuses one that
  // cannot be trusted, so there is always a version here
  if (version === undefined) {
    throw new CLIError(`Could not read the version of ${escapeControls(exec.path)}.`);
  }

  const cross = targets.filter((target) => !isHostTarget(target));

  for (const target of cross) {
    const again = (): Promise<string> =>
      bunTargetRuntime(version, target, (which, discarded, left) => {
        notes.say([fetchNote('bun', which, discarded, target, left)]);
      });

    embeds.set(label(target), {
      again,
      name: `bun ${version} for ${label(target)}`,
      path: await again(),
    });
  }

  return embeds;
}

/**
 * The version of the `bun` that does the bundling, read once for the run.
 *
 * Two things want it: the runtime fetched for a target that is not this machine's is **at this
 * version**, and whether bytecode can be asked for depends on it (SIG-1388). It is read for
 * every Bun run, with nothing to fetch, because a Bun below the floor writes a binary that reads
 * `.env` and runs `bunfig.toml`'s `preload` from wherever it is run, and takes the flags that
 * were meant to stop that without complaint (SIG-1387). A prerelease is only refused where a
 * digest is needed, which is a cross target.
 *
 * @param runtime - Which runtime is being embedded.
 * @param exec - The `bun` that does the bundling.
 * @param targets - What is being built.
 * @returns Its version, or undefined for Node.
 * @throws If it cannot be run, or is too old, or is a prerelease and a target needs a digest.
 */
async function bundlerVersion(
  runtime: Runtime,
  exec: Lease,
  targets: readonly Target[]
): Promise<string | undefined> {
  if (runtime !== 'bun') {
    return undefined;
  }

  const cross = targets.some((target) => !isHostTarget(target));

  // read through `holding()`: it runs the executable, and another build may have removed it
  return holding([exec], () => bunVersion(exec.path, { canary: !cross }));
}

/**
 * Says why a Bun binary is compiled without bytecode.
 *
 * @param version - The bundler's version.
 * @returns The note's lines.
 */
function bytecodeNote(version: string | undefined): string[] {
  return [
    `Compiling without bytecode: it needs Bun ${BUN_BYTECODE_FROM} or newer, and the bun that bundles is ${version}.`,
    'A binary without it starts about twice as slowly. Use a newer Bun with --runtime bun@<version>.',
  ];
}

/**
 * Compiles every target, and leaves nothing behind if one of them fails.
 *
 * The loop used to be a bare `targets.map()`, so a failure on target three of
 * five threw with the first two fully written and nothing saying the set was
 * incomplete -- and the scaffolded release workflow attaches files *by name*,
 * so a truncated release is indistinguishable from a finished one except by
 * the exit code of a step that has already scrolled past.
 *
 * This is `undo()`'s rule in `bundle.ts` applied one layer out: a refused build
 * must leave nothing. The removal cannot itself fail the run, for the reason
 * `undo()` records -- swapping the real diagnostic for one about a file system
 * is how the actual cause gets lost -- and the message names which target
 * failed, since "it failed" over five targets is four questions.
 *
 * @param runtime - Which runtime to embed.
 * @param options - The bundle, the targets, and where they go.
 * @returns What was produced, in the order the targets were named.
 */
async function compileAll(
  runtime: Runtime,
  options: {
    readonly aot: boolean;
    readonly carry: ReadonlyMap<
      string,
      { readonly assets: Readonly<Record<string, string>>; readonly entry: string }
    >;
    readonly bundler: string | undefined;
    readonly embeds: ReadonlyMap<string, Lease>;
    readonly entry: string;
    readonly exec: Lease;
    readonly identity: string | undefined;
    readonly name: string;
    readonly out: string;
    readonly targets: readonly Target[];
  }
): Promise<Built[]> {
  const { aot, bundler, carry, embeds, entry, exec, identity, name, out, targets } = options;
  const compiled: Built[] = [];

  for (const target of targets) {
    const file = outputName(name, target, targets);

    try {
      const one = runtime === 'bun' ? compileWithBun : compileWithNode;

      const embed = embeds.get(label(target));

      // the runtimes were resolved before the bundle, and the compile is where they are used: a
      // cache entry another build removed in between is fetched again, once (SIG-1156)
      const result = await holding(embed ? [exec, embed] : [exec], () =>
        one({
          aot,
          assets: carry.get(label(target))?.assets ?? {},
          bytecode: canBytecode(bundler),
          embed: embed?.path,
          entry: carry.get(label(target))?.entry ?? entry,
          exec: exec.path,
          out: join(out, file),
          sign: identity,
          target,
        })
      );

      compiled.push({ ...result, file, target });
    } catch (e) {
      // the failing target's own file first, then the ones before it. Only the
      // *sign* failure cleans up after itself inside `signed()`; a compiler
      // that dies mid-write -- a full disk over five 85-110 MB binaries, a
      // killed `bun` -- leaves a truncated file under exactly the name the
      // scaffolded release workflow attaches by, which is the
      // indistinguishability this cleanup exists to prevent. It was true of the
      // earlier targets and not of the failing one.
      // the targets built before this one, and only those. The failing
      // target's own file is removed by whoever was writing it -- `written()`
      // in `compile.ts` brackets exactly the part that writes -- which is both
      // more precise and the only version that works for a direct caller of
      // the exported compile functions.
      //
      // The precision matters under `--no-clean`, whose documented promise is
      // to keep what is already there: an earlier attempt at this removed the
      // failing target's path from here, unconditionally, so a refusal that
      // happened *before any write* destroyed the previous release's binary
      // sitting at it. Bracketing the write instead means a pre-write refusal
      // has nothing to clean up, by construction rather than by a stat.
      for (const written of compiled.map((one) => one.file)) {
        try {
          rmSync(join(out, written), { force: true });
        } catch {
          // never over the error being unwound: see `undo()` in `bundle.ts`
        }
      }

      throw new CLIError(
        `Could not package ${label(target)}${compiled.length ? `, and the ${compiled.length} binar${compiled.length === 1 ? 'y' : 'ies'} built before it have been removed` : ''}.\n${messageOf(e)}`
      );
    }
  }

  return compiled;
}

/**
 * An error as `main()` may print it, when what it names may be a caller's path.
 *
 * A file system error is one line that quotes the path it failed on -- `ENOTDIR:
 * not a directory, mkdir '<out>/o'` -- so the whole line is the value's and a
 * newline in it is the value's too: `escapeControls()`, which writes it as
 * `\x0A`, where `escaped()` keeps line breaks for a message with structure of
 * its own and so lets `forged: error: ...` start a line -- and since SIG-552
 * escapes a system error whole as well, which this asks for by a `code` alone
 * because only Node's errors are caught here. Anything else is a message this
 * tool built, whose values were escaped where it built it.
 *
 * @param error - What was thrown.
 * @returns The error to throw instead, with the same class and `code`.
 */
function quoting(error: unknown): unknown {
  if (error instanceof Error && typeof (error as { code?: unknown }).code === 'string') {
    error.message = escapeControls(error.message);
    return error;
  }

  return escaped(error);
}

/**
 * What a failure says, for a message that wraps it.
 *
 * @param error - What was thrown.
 * @returns Its message, with the path a system error names escaped.
 */
function messageOf(error: unknown): string {
  return (quoting(error) as Error).message;
}

/**
 * What the Signed column says.
 *
 * Every darwin binary is signed by this command now, so the cell is the
 * identity that was used and an empty cell means a target where signing is not
 * a thing. It said `bun` for a while, on the reading that Bun signs its own
 * output and this should not claim the credit -- which was retired by measuring
 * a Bun-signed binary that would not run. See `signsOn()`.
 *
 * @param identity - What `sign()` used, if it ran.
 * @returns The cell.
 */
function describeSigning(identity: string | undefined): string {
  if (identity === undefined) {
    return '';
  }

  return identity === '-' ? 'ad-hoc' : escapeControls(identity);
}

/**
 * Writes what was produced, and what each binary costs.
 *
 * The size is the number nobody guesses right: an embedded runtime is tens of
 * megabytes whichever one it is, and the difference between the two is large
 * enough to be worth seeing rather than reading about.
 *
 * @param compiled - What was built, in the order it was named.
 */
function printBinaries(compiled: readonly Built[]): void {
  // the file is named after the app's manifest, for `printSizes()`'s reason in
  // `build.ts`
  const rows = compiled.map((one) => [
    escapeControls(one.file),
    label(one.target),
    `${(one.size / 1048576).toFixed(1)} MB`,
    describeSigning(one.signed),
  ]);

  if (rows.length) {
    writeOut(
      `${table(rows, {
        // stdout's level rather than the process styler's, for the reason
        // `printTree()` records: the default reads stdout whoever is asking
        colorLevel: reportLevel(process.stdout),
        columns: ['Binary', 'Target', { align: 'right', header: 'Size' }, 'Signed'],
      })}\n`
    );
  }
}
