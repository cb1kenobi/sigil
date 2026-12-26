/**
 * `sigil build`: one process in, zero dependencies out.
 *
 * The command the whole toolchain exists for. It reads the app the way `check`
 * does -- the same pass, through `_inspect.ts`, so the two cannot disagree
 * about what a valid app is -- and then bakes the command tree into a generated
 * executable and bundles the lot.
 *
 * ## It refuses to build an app that does not check out
 *
 * `check` first, always. Bundling an app with a type error produces an
 * executable nobody should run, and finding out at run time what a compiler
 * knew at build time is the thing a build is for. Warnings do not stop it: a
 * description the build could not read leaves a command exactly where an
 * unbundled one is, which is a thing to know rather than a thing to fail over.
 *
 * ## Nothing in the output spawns anything
 *
 * A subcommand that spawned would be a second Node startup, a lost stdio
 * inheritance problem and a broken exit code waiting to happen. Commands are
 * dynamic imports, which is what makes the chunks work and what makes a shared
 * component tree possible at all.
 *
 * ## Templates are compiled and the utility sheet is shaken
 *
 * A `ui` template is compiled into the module it was written in, by a rolldown
 * `transform` -- so the tag, the parser and the IR walk shake out of the bundle,
 * and the summary says how many were compiled. What that buys is the *bundle*
 * and not the first frame: a template parse is 1.6us, so the startup cost it was
 * supposed to remove was never there.
 *
 * The stylesheet half is the same shape and the same answer. A second transform
 * rewrites `utilitySheet()` to hold only the rules the app's own source could
 * name, so 383 rules become the dozen an app uses and `UTILITY_CSS` leaves the
 * bundle entirely. What it is *not* is the sheet emitted as data, which SIG-115
 * asked for and which was measured and refused: 13.3 kB of CSS is 103 kB of JS
 * literal against a 9.1 kB parser, so it trades 90 kB for half a millisecond.
 * See `shake.ts`.
 *
 * Both are pure optimizations: an app builds and runs correctly without either.
 *
 * ## It returns data, and a format presents it
 *
 * `format: true` gives it `--json` and `--format`, and the report is what `run()`
 * returns: `check`'s report, and what the build added -- where it wrote, and what.
 * Without a format selected the same things are drawn as they always were. With
 * one, stdout belongs to the serializer, so neither the tables nor the diagnostics
 * nor the notes are also drawn: the body is the report, once, and stderr is empty
 * when the build worked. A fatal result sets `process.exitCode` and is returned
 * rather than thrown, which `check.ts` records the reason for (SIG-1267, SIG-1286).
 */

import {
  bakedUpdateCheck,
  bundleApp,
  checkSettled,
  type BundleOptions,
  type BundleResult,
  checkExtension,
  compileCacheIgnored,
  type BuiltChunk,
  type ChunkLoads,
  type Diagnostic,
  DiagnosticError,
  displayPath,
  readDeclaredFeatures,
  readSettled,
  schemaModule,
  settledNote,
  settledOut,
  type InlinedPackage,
  type ResolvedTree,
  wantsExtension,
  wantsShared,
} from '../build/index.ts';
import { readSigilConfig } from '../config.ts';
import { isQuiet, reportLevel, writeSummary } from '../report.ts';
import {
  appRuns,
  assertBuildable,
  binName,
  assertCleanable,
  buildOutDir,
  buildReads,
  bundleFailure,
  bundleWrites,
  checkReport,
  type CheckReport,
  clean,
  commandsFound,
  configFile,
  createNotes,
  DEFAULT_BUILD_OUT,
  failure,
  inspect,
  type Inspection,
  NATIVE_ADDONS_GUIDE,
  reportDiagnostics,
  reportMore,
  resolveOut,
  SIGIL_JSON_GUIDE,
  utilityRules,
  addCounts,
  addonDiagnostics,
  addonNotes,
  emptyShakeNotes,
  inlinedExternalNotes,
  tally,
  unparsedNotes,
} from './_inspect.ts';
import { command, type AnyCommand } from '@ttylabs/sigil';
import { table } from '@ttylabs/sigil/components/table';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { writeOut } from '@ttylabs/sigil/output';
import { join, relative, resolve } from 'node:path';

/** See `check.ts` for why this is annotated, and why `AnyCommand`. */
const build: AnyCommand = command({
  args: [{ desc: "The app's root, defaulting to the working directory", name: '[dir]' }],
  desc: 'Build an app into a bundle that depends on nothing',
  // the native addons guide is where a package that loads a `.node` file is explained (SIG-1264); the
  // reference pages are generated from this, so a pointer is written here and not in the page
  examples: [
    { label: 'Build the app in this directory into dist', text: 'sigil build' },
    { label: 'Build an app in a monorepo from its root', text: 'sigil build apps/cli' },
    {
      label: 'Turn a feature on, and another off, for good in this build',
      text: 'sigil build --features newDeploy,-legacyAuth',
    },
    {
      label: `A flag beats sigil.json for one build; every key it takes, compileCache included, is in the guide (${SIGIL_JSON_GUIDE})`,
      text: 'sigil build --no-sourcemap',
    },
    {
      label: `Leave a package that loads a native addon as an import; the guide covers carrying it in the build instead (${NATIVE_ADDONS_GUIDE})`,
      text: 'sigil build --external @node-rs/xxhash',
    },
  ],
  // `--json` and `--format`, over what `run()` returns (SIG-1286)
  format: true,
  options: {
    '--bin [file]': {
      desc: 'An executable of your own, bundled instead of a generated one',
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
      desc: 'Settle features for this build, as in newDeploy,-legacyAuth; over sigil.json, name by name',
      multiple: true,
    },
    '--name [name]': {
      desc: 'What the built executable is called. Defaults to the name in package.json',
    },
    '--no-clean': {
      desc: 'Keep what is already in the output directory',
    },
    '--no-shake': {
      desc: 'Keep every utility rule, rather than only the ones the source can name',
    },
    '--no-sourcemap': {
      desc: 'Skip the sourcemaps, which are several times the size of the code',
    },
    '--out [dir]': {
      default: DEFAULT_BUILD_OUT,
      desc: 'Where the bundle goes, relative to the app',
    },
  },

  async run({ argv, format }) {
    // the one place that asks: with a format selected stdout is the serializer's, so what is
    // drawn here is carried by the report instead, and what the report holds is collected
    // either way (SIG-1286)
    const data = format !== undefined;
    const notes = createNotes();
    const later: Diagnostic[] = [];

    const found = inspect({
      commands: argv.commands as string | undefined,
      cwd: String(argv.dir ?? '.'),
      entry: argv.entry as string | undefined,
      features: argv.features as string[] | undefined,
      ownBin: argv.bin !== undefined,
    });

    const reported = data ? tally(found.diagnostics) : reportDiagnostics(found);
    if (reported.fatal) {
      if (data) {
        return buildReport(found, later, notes.said);
      }
      throw failure(found, reported);
    }

    const bin = argv.bin === undefined ? undefined : resolve(found.app.root, String(argv.bin));
    assertBuildable(found, bin);

    // a flag beats the file, which beats the default: `sigil.json` says what
    // this app is always built with, and a flag says what this invocation
    // wants. `--out` carries a `default:`, so what it holds when nobody
    // passed it is that default rather than `undefined` -- which is why it is
    // compared against rather than read for absence.
    //
    // The same imprecision is sharper for a **flag**, and it is worth saying
    // rather than leaving to be found: a declared flag always has a value --
    // `false`, or `true` when negated, never `undefined` -- so an explicit
    // `--shake` is indistinguishable from the default and cannot beat a
    // `"shake": false` in the file. `--no-shake` over a `"shake": true` works,
    // which is the direction that matters, because off is the only thing
    // either flag is offered for. Telling the two apart means re-reading argv
    // for a spelling, which is a second parser disagreeing with the first over
    // a case nobody has. `--sourcemap` is the same and always was.
    const sigilConfig = readSigilConfig(found.app.root);
    const config = sigilConfig.build ?? {};
    const out = resolveOut(
      found.app.root,
      String(argv.out === DEFAULT_BUILD_OUT ? (config.out ?? DEFAULT_BUILD_OUT) : argv.out)
    );

    // the `sigil` key is about where this build writes, which is only known
    // now. A warning, written and counted with the rest: the build is right
    // about what it writes and the manifest is the author's to change
    let counts = reported;
    const learn = (more: readonly Diagnostic[]): void => {
      later.push(...more);
      counts = data ? addCounts(counts, more) : reportMore(found, more, counts);
    };

    learn(checkExtension(found.app, out));

    // a setting this build cannot honor, said once and not refused: the file is one for both commands
    if (sigilConfig.compileCache && bin !== undefined) {
      learn([compileCacheIgnored(configFile(found.app.root), 'bin')]);
    }

    // what this build settles (SIG-1367): the file, with the flag over it name by name. A name the
    // schema does not declare is an error, and so is a schema whose `features` cannot be read while
    // there is a name to check against them
    const settled = readSettled(sigilConfig.features, argv.features as string[] | undefined);
    learn(
      checkSettled(settled, () => readDeclaredFeatures(found.app), {
        config: configFile(found.app.root),
        schema: schemaModule(found.app.entry),
      })
    );
    if (counts.fatal) {
      if (data) {
        return buildReport(found, later, notes.said);
      }
      throw failure(found, counts);
    }

    const name = binName(found, (argv.name as string | undefined) ?? config.name);

    const guard = {
      clean: argv.clean !== false,
      // a directory only the file named has to be inside the app to be emptied
      fromFile:
        argv.out === DEFAULT_BUILD_OUT && config.out !== undefined
          ? ('build.out' as const)
          : undefined,
      reads: buildReads(found, bin),
      root: found.app.root,
      writes: bundleWrites(name, sigilConfig.compileCache),
    };

    // what is known before the bundle is refused before the bundle; the
    // removal itself waits for the graph, which is what says whether `out`
    // holds a module nothing else knew about -- see `clean()`
    assertCleanable(out, guard);

    const options = {
      app: found.app,
      beforeWrite: (modules) => clean(out, guard, modules),
      bin,
      binName: name,
      // the packages `sigil.json` lists, whose native addons are copied beside the output; any
      // other package that reaches one is left as an import (SIG-1249)
      carryAddons: config.addons ?? [],
      // the executable becomes a launcher that turns Node's compile cache on (SIG-1347)
      compileCache: sigilConfig.compileCache,
      crashes: sigilConfig.crashes,
      defaultLocale: sigilConfig.locale,
      extension: wantsExtension(found.app),
      external: (argv.external as string[] | undefined) ?? config.external ?? [],
      features: settled.values,
      out,
      // what `sigil.json` says this app builds into, which the style shake
      // must not read as source whatever `--out` is this time
      outputs: [buildOutDir(found.app.root, sigilConfig)],
      safelist: config.safelist,
      shake: argv.shake !== false && config.shake !== false,
      sourcemap: argv.sourcemap !== false && config.sourcemap !== false,
      tree: { commands: found.commands, diagnostics: [] } satisfies ResolvedTree,
      // not compiled: what this produces still needs a runtime installed, so
      // its update check can spawn one and outlive the CLI the way the
      // default path always has
      updateCheck: bakedUpdateCheck({
        compiled: false,
        config: sigilConfig,
        packageName: found.app.manifest.name,
      }),
    } satisfies BundleOptions;

    const result = await bundleApp(options).catch((e: unknown) => {
      // a template the bundle refused is a finding about a file, which a report carries
      if (data && e instanceof DiagnosticError) {
        return e;
      }
      throw bundleFailure(found, counts, e);
    });

    if (result instanceof DiagnosticError) {
      return buildReport(found, [...later, ...result.diagnostics], notes.said);
    }

    // the form of the extension that leaves the runtime to its host, written beside the
    // first (SIG-1013): a second pass over the same app, because what is external is
    // the whole bundle's. It empties nothing -- that was the first pass's -- and has no
    // update check, which is a call the runtime makes and this form does not hold
    const shared = wantsShared(found.app)
      ? await bundleApp({
          ...options,
          beforeWrite: undefined,
          // what the first pass found to leave out, so that this one does not find it again
          external: result.external,
          shared: true,
          updateCheck: undefined,
        }).catch((e: unknown) => {
          if (data && e instanceof DiagnosticError) {
            return e;
          }
          throw bundleFailure(found, counts, e);
        })
      : undefined;

    if (shared instanceof DiagnosticError) {
      return buildReport(found, [...later, ...shared.diagnostics], notes.said);
    }

    // the two tables are what the summary says at greater length -- what was
    // produced and what it costs -- so a quiet build loses them with it. Asked
    // here rather than inside each printer, because the question is "is this
    // progress" and the printers answer "here is a table"
    if (!isQuiet()) {
      printSizes(shared ? mergeChunks(result.chunks, shared.chunks) : result.chunks);
      printInlined(result.inlined);
    }
    // a `--bin` build bakes no tree, so it leaves nothing out whatever it settled
    const settledSaid = settledNote(
      settled,
      bin === undefined ? settledOut(found.commands, settled.values) : 0
    );
    notes.say(
      ...(settledSaid === undefined ? [] : [[settledSaid]]),
      ...emptyShakeNotes(result.styles),
      ...unparsedNotes(result.styles, found.app.root),
      ...inlinedExternalNotes(result.inlined),
      ...addonNotes(result)
    );
    learn(
      addonDiagnostics(result, {
        installed: found.app.manifest.installed,
        manifest: found.app.manifest.path,
        root: found.app.root,
      })
    );

    writeSummary(
      [
        ...appRuns(found.app),
        `${commandsFound(found)}${
          result.templates
            ? ` and ${result.templates} template${result.templates === 1 ? '' : 's'}`
            : ''
        } into`,
        // the comma rides on this run rather than being one of its own,
        // because a run is a *word*: a lone comma would be drawn with a space
        // in front of it. And it is a comma rather than a parenthetical
        // because the runs are joined by a space off a terminal, and `, N
        // warnings` is what `main` wrote -- the byte-for-byte promise covers
        // `build` as well as `check`
        `${writtenFiles(found.app.root, [result.bin, result.extension, shared?.bin])}${
          result.styles || counts.warnings ? ',' : ''
        }`,
        // only when a sheet was actually shaken, which is only when the app
        // called `utilitySheet()`: saying nothing is the right answer for an
        // app with no utility sheet in its bundle, and `383 of 383` would be
        // a sentence about a sheet that is not there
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
      return buildReport(found, later, notes.said, { out, result, shared });
    }
  },
});

export default build;

/** What `sigil build` returns, and so what a selected format presents (SIG-1286). */
export interface BuildReport extends CheckReport {
  /** The executable, relative to the app, or `null` when nothing was built. */
  readonly bin: string | null;
  /** The module a host mounts, when the app is an extension. */
  readonly extension: string | null;
  /** Everything written but the sourcemaps, largest first, as the table lists it. */
  readonly files: readonly { file: string; loads: ChunkLoads; size: number }[];
  /** What the bundle inlined, largest first, in bytes before minification. */
  readonly inlined: readonly { bytes: number; name: string }[];
  /** What the build says besides its diagnostics, in the words a terminal is shown. */
  readonly notes: readonly string[];
  /** Where it wrote, relative to the app, or `null` when nothing was built. */
  readonly out: string | null;
  /** The form of the extension that leaves the runtime to its host, when one was written. */
  readonly shared: string | null;
  /** What shaking the utility sheet came to, or `null` when it did not shake. */
  readonly styles: { kept: number; total: number; variants: number } | null;
}

/**
 * What the build produced, as the data `sigil build` returns, on top of what `check` reports.
 *
 * `checkReport()` is the diagnostics and the type check, with what was found after the read
 * appended; this adds where the build wrote and what. Every path is relative to the app and
 * written with forward slashes, which is how a diagnostic names a file, so one reads the whole
 * report the same way. `ok` is whether the build finished, which is what the exit code says: a
 * warning found along the way does not change it, and nothing built is `ok: false` with every
 * other field empty rather than absent.
 *
 * @param found - What reading the app turned up.
 * @param later - What was found after the read.
 * @param notes - What the build said besides.
 * @param built - What the build wrote, or nothing when it did not get that far.
 * @returns The report, with the exit code set when it is not `ok`.
 */
function buildReport(
  found: Inspection,
  later: readonly Diagnostic[],
  notes: readonly string[],
  built?: {
    readonly out: string;
    readonly result: BundleResult;
    readonly shared: BundleResult | undefined;
  }
): BuildReport {
  const shown = (file: string): string => displayPath(relative(found.app.root, file) || file);
  const report = { ...checkReport(found, later), ok: built !== undefined, notes };

  if (!built) {
    // set beside the report and not thrown, because a thrown error leaves through the
    // serializer's error form and takes the body with it
    process.exitCode = 1;

    return {
      ...report,
      bin: null,
      extension: null,
      files: [],
      inlined: [],
      out: null,
      shared: null,
      styles: null,
    };
  }

  const { out, result, shared } = built;

  return {
    ...report,
    bin: shown(result.bin),
    extension: result.extension === undefined ? null : shown(result.extension),
    files: (shared ? mergeChunks(result.chunks, shared.chunks) : result.chunks)
      .filter((chunk) => !chunk.name.endsWith('.map'))
      .map((chunk) => ({
        file: shown(join(out, chunk.name)),
        loads: chunk.loads,
        size: chunk.size,
      })),
    inlined: result.inlined.map((pkg) => ({ bytes: pkg.bytes, name: pkg.name })),
    out: shown(out),
    shared: shared ? shown(shared.bin) : null,
    styles: result.styles
      ? { kept: result.styles.kept, total: result.styles.total, variants: result.styles.variants }
      : null,
  };
}

/**
 * What two passes wrote, largest first, with a file both wrote listed once.
 *
 * A chunk with no runtime in it is the same bytes under the same name in both, and a name is a
 * file.
 *
 * @param first - The first pass's chunks.
 * @param second - The second's.
 * @returns Both.
 */
function mergeChunks(first: readonly BuiltChunk[], second: readonly BuiltChunk[]): BuiltChunk[] {
  const names = new Set(first.map((chunk) => chunk.name));

  return [...first, ...second.filter((chunk) => !names.has(chunk.name))].sort(
    (a, b) => b.size - a.size
  );
}

/**
 * The files a build wrote, as the summary says them: `a`, `a and b`, `a, b and c`.
 *
 * @param root - The app, which they are shown relative to.
 * @param files - Absolute paths, with the ones that were not written left `undefined`.
 * @returns The sentence's list.
 */
function writtenFiles(root: string, files: readonly (string | undefined)[]): string {
  const shown = files
    .filter((file): file is string => file !== undefined)
    .map((file) => displayPath(relative(root, file) || file));

  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]!;
}

/**
 * Writes what the build produced and what each piece costs.
 *
 * Startup time is the metric the whole design is pointed at, so what loads on
 * the fast path and what does not is worth saying rather than leaving somebody
 * to stat the directory. What `--help` pays for is the entry and every chunk it
 * imports statically, which is `startup`; a `dynamic` chunk is reached only
 * through an `import()`, a command's or the runtime's own, so it loads when
 * something asks for it -- which for the runtime's parser is every run. Which
 * is which is read off the graph rather than off "not the entry" -- see
 * `ChunkLoads` and `chunkLoads()`.
 *
 * @param chunks - What was written, largest first.
 */
function printSizes(chunks: readonly BuiltChunk[]): void {
  // a chunk's name is the app's: the entry is named after the manifest, so the
  // name is escaped the way the summary under it escapes the same name -- the
  // table would drop the control character, and the two would then disagree
  // about what the file is called (SIG-457)
  const rows = chunks
    .filter((chunk) => !chunk.name.endsWith('.map'))
    .map((chunk) => [
      escapeControls(chunk.name),
      `${(chunk.size / 1024).toFixed(1)} kB`,
      chunk.loads,
    ]);

  if (rows.length) {
    writeOut(
      `${table(rows, {
        // stdout's level rather than the process styler's, for the reason
        // `printTree()` records: the default reads stdout whoever is asking
        colorLevel: reportLevel(process.stdout),
        columns: ['File', { align: 'right', header: 'Size' }, 'Loads'],
      })}\n`
    );
  }
}

/**
 * Writes what the bundle inlined, which is what the app's own imports cost.
 *
 * The zero-dependency promise is about what *sigil* adds; everything an app
 * imports is in the executable, and a build that silently inlines a
 * two-megabyte library has told the author nothing they could act on. This is
 * the plain statement SIG-73 asked for and SIG-115 carried.
 *
 * Beside the chunk table rather than folded into it, because the two answer
 * different questions: one is what loads when, and this is what is in it. The
 * column is called `Code` rather than `Size` for the same reason -- these are
 * pre-minification bytes and the chunk sizes are not, so they deliberately do
 * not add up to each other, and `inlinedPackages()` records why there is no
 * per-package number on the other side of the minifier.
 *
 * @param inlined - The packages, largest first.
 */
function printInlined(inlined: readonly InlinedPackage[]): void {
  if (!inlined.length) {
    return;
  }

  writeOut(
    `${table(
      // a package name is whatever the package's manifest says, for
      // `printSizes()`'s reason
      inlined.map((pkg) => [escapeControls(pkg.name), `${(pkg.bytes / 1024).toFixed(1)} kB`]),
      {
        colorLevel: reportLevel(process.stdout),
        columns: ['Inlined', { align: 'right', header: 'Code' }],
      }
    )}\n`
  );
}
