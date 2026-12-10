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
 */

import {
  bakedUpdateCheck,
  bundleApp,
  type BundleOptions,
  checkExtension,
  type BuiltChunk,
  displayPath,
  type InlinedPackage,
  type ResolvedTree,
  wantsExtension,
  wantsShared,
} from '../build/index.ts';
import { readSigilConfig } from '../config.ts';
import { isQuiet, reportLevel, writeSummary } from '../report.ts';
import {
  appRuns,
  binName,
  assertCleanable,
  buildOutDir,
  buildReads,
  bundleFailure,
  bundleWrites,
  clean,
  commandsFound,
  DEFAULT_BUILD_OUT,
  failure,
  inspect,
  reportDiagnostics,
  reportMore,
  resolveOut,
  utilityRules,
  warnEmptyShake,
  warnUnparsed,
  type Inspection,
} from './_inspect.ts';
import { command, type AnyCommand } from '@ttylabs/sigil';
import { table } from '@ttylabs/sigil/components/table';
import { CLIError, escapeControls } from '@ttylabs/sigil/error-handler';
import { writeOut } from '@ttylabs/sigil/output';
import { relative, resolve } from 'node:path';

/** See `check.ts` for why this is annotated, and why `AnyCommand`. */
const build: AnyCommand = command({
  args: [{ desc: "The app's root, defaulting to the working directory", name: '[dir]' }],
  desc: 'Build an app into a bundle that depends on nothing',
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

  async run({ argv }) {
    const found = inspect({
      commands: argv.commands as string | undefined,
      cwd: String(argv.dir ?? '.'),
      entry: argv.entry as string | undefined,
      ownBin: argv.bin !== undefined,
    });

    const reported = reportDiagnostics(found);
    if (reported.fatal) {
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
    const counts = reportMore(found, checkExtension(found.app, out), reported);

    const name = binName(found, (argv.name as string | undefined) ?? config.name);

    const guard = {
      clean: argv.clean !== false,
      reads: buildReads(found, bin),
      root: found.app.root,
      writes: bundleWrites(name),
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
      crashes: sigilConfig.crashes,
      defaultLocale: sigilConfig.locale,
      extension: wantsExtension(found.app),
      external: (argv.external as string[] | undefined) ?? config.external ?? [],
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
      throw bundleFailure(found, counts, e);
    });

    // the form of the extension that leaves the runtime to its host, written beside the
    // first (SIG-1013): a second pass over the same app, because what is external is
    // the whole bundle's. It empties nothing -- that was the first pass's -- and has no
    // update check, which is a call the runtime makes and this form does not hold
    const shared = wantsShared(found.app)
      ? await bundleApp({
          ...options,
          beforeWrite: undefined,
          shared: true,
          updateCheck: undefined,
        }).catch((e: unknown) => {
          throw bundleFailure(found, counts, e);
        })
      : undefined;

    // the two tables are what the summary says at greater length -- what was
    // produced and what it costs -- so a quiet build loses them with it. Asked
    // here rather than inside each printer, because the question is "is this
    // progress" and the printers answer "here is a table"
    if (!isQuiet()) {
      printSizes(shared ? mergeChunks(result.chunks, shared.chunks) : result.chunks);
      printInlined(result.inlined);
    }
    warnEmptyShake(result.styles);
    warnUnparsed(result.styles, found.app.root);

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
  },
});

export default build;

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
 * Refuses the combinations that would produce an executable that cannot work.
 *
 * A `--bin` of the app's own is bundled as it stands, so whatever `commands` it
 * declares is what it gets -- and a filesystem router bundled that way reads
 * directories that are not there beside the executable. That is a run-time
 * failure the build can see coming, which makes it a build error: the generated
 * entry exists precisely so the tree can be baked, and an app using both is
 * asking for two answers.
 *
 * @param found - What reading the app turned up.
 * @param bin - The executable the caller named, if any.
 * @throws If the pair cannot produce a working app.
 */
function assertBuildable(found: Inspection, bin: string | undefined): void {
  if (!bin) {
    return;
  }

  // an executable of the app's own calls `main()` itself, so there is no schema
  // for a host to mount: the manifest asks for something this cannot make
  if (wantsExtension(found.app)) {
    throw new CLIError(
      'Cannot combine --bin with the "sigil.extension" key in package.json: an executable of your own calls main() itself, so there is no schema for a host to mount. Drop --bin and let the build generate the executable, or drop the key.'
    );
  }

  // `kind` is `inline` for a command the schema wrote out and one of the route
  // kinds for one a directory walk found -- so a walked tree beside a `--bin`
  // is the router, which cannot survive bundling
  const walked = found.commands.find((cmd) => cmd.kind !== 'inline');
  if (walked) {
    // a walked name is a file's name, and `main()` prints this as it stands
    throw new CLIError(
      `Cannot combine --bin with a filesystem command directory: "${escapeControls(walked.name)}" was found by walking, and a built executable has no directories to walk. Write the commands out in the schema, or drop --bin and let the build generate the executable.`
    );
  }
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
