/**
 * Reading an app, for the commands that all have to.
 *
 * `check` is this and a report. `build` is this, the same report, and then a
 * bundle. `package` is `build` and then a compiler -- which is why it is one
 * module rather than implementations that agree for now: a failure in `check`
 * has to be a failure in both the others, or they come to disagree about what a
 * valid app is and the fast one stops meaning anything.
 *
 * What is here beyond the read is what those commands have to answer
 * *identically* rather than merely similarly: where the output goes, what the
 * executable is called, and which directory must not be emptied. The last of
 * those is the one with teeth, and it is why they are shared rather than
 * written twice -- `package` had its own copy for an afternoon and the copy was
 * wrong in a way that only showed up on an `--out` outside the app.
 *
 * The `_` prefix is this repo's own rule, read from the inside: an entry in a
 * commands directory that starts with one is not a route. Nothing walks
 * `src/commands/` today -- the toolchain's schema is written out -- but it will
 * once the CLI routes itself, and a helper that quietly became a command called
 * `_inspect` is exactly the footgun the prefix was invented for.
 */

import {
  appFile,
  appKeys,
  assertAot,
  assertAotVersion,
  bakedUpdateCheck,
  checkExtension,
  checkCatalogs,
  checkMainSettings,
  checkRelativeExtensions,
  checkRuntime,
  checkSettled,
  compileCacheIgnored,
  planExtensions,
  checkSchemaUpdateCheck,
  compileTemplates,
  DiagnosticError,
  describeAddon,
  discoverApp,
  displayPath,
  escapeMessage,
  exportsNoSchema,
  forgetParsedModules,
  isFatal,
  landsAt,
  parseSpec,
  parseTarget,
  readAppCatalogs,
  readAppCommands,
  readDeclaredFeatures,
  readSettled,
  resolveCommandTree,
  schemaModule,
  settleListed,
  TemplateCompileError,
  templateDiagnostics,
  typeCheck,
  walkTree,
  wantsExtension,
  type AppCatalogs,
  type BundleResult,
  type Diagnostic,
  type DiscoveredApp,
  type ResolvedCommand,
  type InlinedPackage,
  type Runtime,
  type ShakenStyles,
  type TypeCheckResult,
} from '../build/index.ts';
import {
  CONFIG_FILES,
  configFile,
  readSigilConfig,
  type PackageConfig,
  type SigilConfig,
} from '../config.ts';
import { readConfig } from '../registry/index.ts';
import { plainText, reportLevel, writeDiagnostics, writeNote, writeSummary } from '../report.ts';
import { SITE_URL } from '../scaffold/agents.ts';
import { word } from '../shell.ts';
import { CLIError } from '@ttylabs/sigil';
import { table } from '@ttylabs/sigil/components/table';
import { physicalPath } from '@ttylabs/sigil/config';
import type { TextRun } from '@ttylabs/sigil/element';
import { escapeControls, isSystemError } from '@ttylabs/sigil/error-handler';
import { SIGIL_KEYS } from '@ttylabs/sigil/internal/i18n-keys';
import { routeErrorPath } from '@ttylabs/sigil/internal/routes';
import { writeOut } from '@ttylabs/sigil/output';
import { isInside } from '@ttylabs/sigil/paths';
import { existsSync, lstatSync, readFileSync, rmSync, statSync, type BigIntStats } from 'node:fs';
import nodePath, { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** What reading an app turned up. */
export interface Inspection {
  /** The app, and the entry the conventions chose. */
  readonly app: DiscoveredApp;
  /**
   * Every file a catalog loader on its entry names by a literal `import()`,
   * whether or not it read as a catalog. Kept for the reason
   * `commandDir` is: the bundle reads them again, so emptying the directory
   * they are in is emptying the app's source.
   */
  readonly catalogFiles: readonly string[];
  /**
   * The directory its commands were walked from, when they were walked rather
   * than written out. Kept because emptying it is emptying the app's source --
   * see `assertCleanable()`.
   */
  readonly commandDir?: string;
  /** Its commands, however its schema declares them. */
  readonly commands: readonly ResolvedCommand[];
  /** Everything worth saying, in the order it was found. */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * Whether the schema is itself the command, which is a single-command app.
   *
   * There is then nothing to walk and nothing to bake, so `commands` is empty
   * and that is the right answer rather than a problem. It is carried here so
   * that a summary can say `the root command` instead of `0 commands`, which
   * would be indistinguishable from a tree this failed to read -- the one
   * thing the count exists to make visible.
   */
  readonly root: boolean;
  /** What the type check did, or why it did not. */
  readonly types: TypeCheckResult;
}

/** Where to look and what to trust. */
export interface InspectOptions {
  /**
   * Whether the caller only reports on the app and will never produce one, which
   * is `sigil check`. An entry that exports no schema is a warning there and an
   * error everywhere else: a source-run app is a thing to check, and a built one
   * is not (SIG-567).
   */
  readonly checkOnly?: boolean;
  /** A command directory, when the entry does not say or says wrong. */
  readonly commands?: string;
  /** The app's root. */
  readonly cwd: string;
  /** The schema module, when the conventions find the wrong one. */
  readonly entry?: string;
  /** The `--features` given, which change what is judged while the app is read. */
  readonly features?: readonly string[];
  /**
   * Whether the build is of an executable of the app's own (`--bin`), which calls `main()`
   * itself with the schema it has: there is no generated entry to bundle an extension
   * into, so none is said to be bundled.
   */
  readonly ownBin?: boolean;
}

/**
 * Reads an app: what it is, whether it type-checks, and what commands it has.
 *
 * @param options - Where to look.
 * @returns What it found.
 * @throws If there is no app here at all. Everything else is a diagnostic.
 */
export function inspect(options: InspectOptions): Inspection {
  // where a build starts, so the passes from here to the bundle share each
  // module's tree and a process that builds again holds one build's trees
  forgetParsedModules();

  const diagnostics: Diagnostic[] = [];

  // the app before anything else: a directory that does not depend on the
  // runtime is not one this can read, and saying so is more use than reporting
  // that it has no `commands/` directory
  const app = discoverApp(resolve(options.cwd), { entry: options.entry });

  // the code a build writes imports from the app's own runtime, so a runtime this
  // toolchain was not written against is refused before anything is read or
  // compiled -- the type check would only report its helpers as missing (SIG-1114)
  checkRuntime(app);

  // the type check answers for the whole app rather than for the routes, so it
  // runs whatever the tree turns out to be
  const types = typeCheck({ cwd: app.root });
  diagnostics.push(...types.diagnostics);

  const read: Diagnostic[] = [];
  const found = findCommands(app, options.commands, read);
  diagnostics.push(...settleListed(read, settledBy(app.root, options.features)));

  const catalogs = readAppCatalogs(app);
  diagnostics.push(...checkTranslations(app, catalogs, diagnostics));

  // a built app imports the entry for a `default` or `schema` export, so an entry
  // with neither builds and then stops at start. Under `--commands` too, which says
  // where the commands are and not where the schema is. An error for a caller that
  // produces an app and a warning for `check`, which also reads apps that are only
  // ever run from source (SIG-567)
  if (exportsNoSchema(app.entry)) {
    diagnostics.push({
      file: app.entry,
      message:
        'this entry exports none of what a built app needs, a default or a schema export: ' +
        'export the schema as the default and call main() from a runner of its own',
      severity: options.checkOnly ? 'warning' : 'error',
    });
  }

  // a `settings` passed to the app's own `main()` is lost in the built app, which
  // calls `main({ schema })` itself -- so say so, where the app has not moved it
  diagnostics.push(...checkMainSettings(app));

  // a sigil extension declared with a literal path is bundled into the app. One that is
  // not and has a relative path works from source and is not found next to the built
  // app, which copies nothing into dist/
  // (`--bin` writes no entry to bundle into, so it plans nothing and says nothing of bundling)
  if (options.ownBin) {
    diagnostics.push(...checkRelativeExtensions(app, found.commands, new Set(), true));
  } else {
    const extensions = planExtensions(app, found.commands);
    diagnostics.push(
      ...extensions.diagnostics,
      ...checkRelativeExtensions(app, found.commands, extensions.settled)
    );
  }

  // a checker the update check will refuse when the app runs, which `check()`
  // reports only under `DEBUG`: the toolchain is where an author is looking
  diagnostics.push(...checkSchemaUpdateCheck(app.entry));

  diagnostics.push(...checkTemplates(app, found.commands));

  return {
    app,
    catalogFiles: catalogs.files,
    commandDir: found.dir,
    commands: found.commands,
    diagnostics: options.checkOnly ? diagnostics : diagnostics.filter((each) => !each.checkOnly),
    root: found.root,
    types,
  };
}

/**
 * The `ui` templates in the modules this pass already reads that cannot be
 * compiled.
 *
 * The entry, the file the schema is written in when that is another one
 * (`schemaModule()`, which every other schema reader asks), and every command
 * module, which is what `check` has always read -- not every module in the app,
 * which only the bundler knows: a template in a helper the commands import is found by `bundleApp()`'s transform instead,
 * through the same `templateDiagnostics()`, so `build` and `package` say the
 * same line about it that `check` says about one here. Walking the app's tree
 * to close that gap was not taken, because a tree holds fixtures and tests
 * nobody bundles, and refusing an app over a template in a file nothing
 * imports is a refusal the build would not have made.
 *
 * A module that does not read or does not parse contributes nothing here:
 * reading its commands has already said so, and the bundler says so again.
 *
 * @param app - The app.
 * @param commands - Its resolved commands.
 * @returns An error per template that cannot be compiled.
 */
function checkTemplates(app: DiscoveredApp, commands: readonly ResolvedCommand[]): Diagnostic[] {
  // the schema's own file is one this pass reads whether or not the entry is it
  // (SIG-566), and a Set is what keeps it from being compiled twice when it is also
  // the entry or a command module
  const modules = new Set([app.entry, schemaModule(app.entry)]);
  for (const { command } of walkTree(commands)) {
    if (command.module) {
      modules.add(command.module);
    }
  }

  const found: Diagnostic[] = [];
  for (const file of modules) {
    try {
      compileTemplates(file, readFileSync(file, 'utf-8'));
    } catch (e: unknown) {
      if (e instanceof TemplateCompileError) {
        found.push(...templateDiagnostics(e));
      }
    }
  }
  return found;
}

/**
 * What the app's catalogs do and do not cover.
 *
 * Nothing at all for an app that declares no `locales`, which is most of them
 * -- the entry is parsed either way by the command reader, so what this costs
 * such an app is one walk for a property that is not there.
 *
 * The check is here rather than at run time for the reason the runtime falls
 * back silently: a missing key renders a correct English sentence, so a German
 * build with seven English messages in it is still better than an English one,
 * and loud-at-runtime would make a partial catalog -- the normal state of a
 * translation -- worse than no catalog. What is actually wrong is a key that
 * falls back *forever* with nobody told, and that is a thing only a build can
 * see.
 *
 * @param app - The app.
 * @param read - Its catalogs, as `readAppCatalogs()` found them.
 * @param found - The diagnostics so far, so a catalog that could not be read is
 * not then reported as empty.
 * @returns One diagnostic per missing key and per orphan key.
 */
function checkTranslations(
  app: DiscoveredApp,
  read: AppCatalogs,
  found: Diagnostic[]
): readonly Diagnostic[] {
  if (!read.declared) {
    return [];
  }

  found.push(...read.diagnostics);

  if (!read.catalogs.length) {
    return [];
  }

  return checkCatalogs({
    catalogs: read.catalogs,
    // the schema's `locales` is what the catalogs were read from
    file: schemaModule(app.entry),
    framework: SIGIL_KEYS,
    keys: appKeys(app.root),
  });
}

/**
 * Refuses the combinations that would produce an executable that cannot work.
 *
 * `sigil build --bin` and `sigil check --bin` both ask it, so that a check says what the
 * build will do with the same flag (SIG-1043).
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
export function assertBuildable(found: Inspection, bin: string | undefined): void {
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
  const walked = [...walkTree(found.commands)].find(
    ({ command }) => command.kind !== 'inline'
  )?.command;
  if (walked) {
    // a walked name is a file's name, and `main()` prints this as it stands
    throw new CLIError(
      `Cannot combine --bin with a filesystem command directory: "${escapeControls(walked.name)}" was found by walking, and a built executable has no directories to walk. Write the commands out in the schema, or drop --bin and let the build generate the executable.`
    );
  }
}

/**
 * What `sigil.json` says wrong with itself, as diagnostics.
 *
 * `check` answers for the app and the app's configuration is part of it: a
 * `sigil.json` that `build` refuses must not be one `check` calls clean, which
 * is what the fast loop is for. It is `inspect()`'s sibling rather than part of
 * it, because `build` and `package` read the file themselves, after the report
 * and for their own section, and raise what it says as the plain error they
 * always did -- folding it in there would change what every build prints.
 *
 * There is no second validator here. `readSigilConfig()` is the one reader every
 * command reads the file through, and it already validates **every** section --
 * `build`, `package`, `reference`, `updateCheck`, `components` and `locale` --
 * and refuses `sigil.json` and `sigil.jsonc` side by side, so calling it is the
 * whole of the verdict for the file's shape. What it leaves to the command that
 * uses the value is whether `package.runtime` and `package.target` are a runtime
 * and a platform, which `sigil package` asks `parseSpec()` and `parseTarget()`,
 * and whether `updateCheck` can be baked, which `build` and `package` ask
 * `bakedUpdateCheck()`; those are asked here, by the same functions, so a file
 * either would refuse for them is one `check` refuses. The same for where
 * `components` leads, which `sigil add` asks `readConfig()`.
 *
 * And the output directories are asked of `assertCleanable()`, with what `build`
 * and `package` do when they are given no flags: `build.out` and `package.out`
 * from the file, cleaning on, no `--bin`, and the default name. Everything it reads is known before a bundle
 * exists -- `build` asks it at the same point -- so it is the same function over
 * the same `reads` and the answer is `build`'s own sentence. What it cannot know
 * is what `--out`, `--bin`, `--name` and `--no-clean` will say on the command
 * line, and what only the bundle knows: a module in the graph that `inspect()`
 * never read, which `clean()` refuses later. `package`'s refusal of
 * `build.external` stays with `package`.
 *
 * And one warning that is the file's own to give: `"compileCache"` beside a `package` section,
 * which `sigil package` would ignore it for (SIG-1364). See `unusedCompileCache()`.
 *
 * @param found - What reading the app turned up.
 * @returns Diagnostics for the file, or none.
 */
export function checkConfig(found: Inspection): Diagnostic[] {
  const { root } = found.app;

  try {
    const config = readSigilConfig(root);
    const { package: packaging } = config;
    const packageName = found.app.manifest.name;

    // what `build` and `package` both make of `updateCheck` before they bundle:
    // a `repo` that is not `owner/name`, and an npm check with no name to ask
    // about, are refused there and nowhere else. Asked of the same function
    // with the same arguments, which is what keeps it the same answer
    bakedUpdateCheck({ compiled: false, config, packageName });

    // a falsy runtime is the one `package` asks about rather than parses
    if (packaging?.runtime) {
      parseSpec(packaging.runtime);
    }

    for (const target of packaging?.target ?? []) {
      parseTarget(target);
    }

    // what `package` refuses about "aot" from the file alone, by the same functions (SIG-1389). A file
    // that names no runtime is one `package` will ask about, and AOT is Bun's, so it is read as Bun:
    // what it cannot know is the version of a `bun` on PATH, which only a run that fetches can.
    // And not the targets, which are refused against the machine that runs this: a file that says
    // `"aot": true` beside `darwin-arm64` is a good file, and `check` would call it clean on a Mac
    // and refuse it on a Linux CI job. `package` is where a target is held to its host
    if (packaging?.aot) {
      const spec = packaging.runtime ? parseSpec(packaging.runtime) : undefined;

      assertAot(spec?.runtime ?? 'bun', []);

      if (spec?.version !== undefined) {
        assertAotVersion(spec.version);
      }
    }

    // a name the file settles that the schema does not declare (SIG-1367), which `build` and `package` refuse.
    // The flag is theirs and is not here: a file is what `check` reads
    const unsettled = checkSettled(
      readSettled(config.features, undefined),
      () => readDeclaredFeatures(found.app),
      {
        config: configFile(root),
        schema: schemaModule(found.app.entry),
      }
    );

    // the guard `build` raises before it bundles, asked with the defaults it
    // would use: `build.out` from the file, cleaning on, and no `--bin`. No
    // `writes`: those are asked only of a build that is not cleaning, which is
    // the one thing this is not. It is the file's to answer for only when the
    // file chose the directory; otherwise it is the default `dist`, which is a
    // fact about the app and not about a file that never mentioned it.
    // And the same of `package.out`, when the file names one (SIG-1399): the
    // default `release` is `package`'s own to look at
    const reads = buildReads(found);
    const outputs: { fromFile: OutputGuard['fromFile']; out: string }[] = [
      {
        fromFile: config.build?.out === undefined ? undefined : 'build.out',
        out: buildOutDir(root, config),
      },
      ...(packaging?.out === undefined
        ? []
        : [{ fromFile: 'package.out' as const, out: resolveOut(root, packaging.out) }]),
    ];
    const refused: Diagnostic[] = [];
    for (const { fromFile, out } of outputs) {
      try {
        assertCleanable(out, { clean: true, fromFile, reads, root });
      } catch (e: unknown) {
        refused.push({
          file: fromFile === undefined ? found.app.entry : configFile(root),
          message: (e as Error).message,
          severity: 'error',
        });
      }
    }

    // a components directory that a link takes out of the app, which `add` refuses.
    // One the file names is the file's to answer for. A conventional one is a fact
    // about the app, which nothing but `add` reads, so an app that shares its
    // components through a link is told and not failed
    try {
      readConfig(root);
    } catch (e: unknown) {
      const declared = config.components !== undefined;
      refused.push({
        file: declared ? configFile(root) : found.app.entry,
        message: (e as Error).message,
        severity: declared ? 'error' : 'warning',
      });
    }

    return [...unsettled, ...refused, ...unusedCompileCache(root, config)];
  } catch (e: unknown) {
    return [{ file: configFile(root), message: (e as Error).message, severity: 'error' }];
  }
}

/**
 * Whether the file commits the app to `sigil package` (SIG-1364).
 *
 * The `package` section is read by that command and no other, so a runtime, a target or an
 * output directory in it, or `"aot"`, is the app saying it is packaged. An empty section, or one whose
 * keys are all empty, says nothing: a falsy runtime is the one `package` itself asks about
 * rather than parses.
 *
 * @param packaging - The file's `package` section.
 * @returns `true` when it names a runtime, a target or an output directory.
 */
function packagedByFile(packaging: PackageConfig | undefined): boolean {
  return Boolean(
    packaging?.runtime || packaging?.target?.length || packaging?.out || packaging?.aot
  );
}

/**
 * The warning `sigil package` would print for `"compileCache"`, said by `check` when the file
 * is what shows the app is packaged (SIG-1364).
 *
 * `check` cannot know which command comes next, so it says this only where the evidence is in
 * the file: `"compileCache": true` beside a `package` section that names a runtime, a target
 * or an output directory. `--bin` is a flag and never in the file, so nothing here can say the
 * `'bin'` sentence. It is a warning, the lowest severity a report has, and the sentence is
 * `compileCacheIgnored()`'s -- the same diagnostic `package` raises, not a copy of it.
 *
 * @param root - The app's root.
 * @param config - What `readSigilConfig()` made of the file.
 * @returns One warning, or none.
 */
function unusedCompileCache(root: string, config: SigilConfig): Diagnostic[] {
  return config.compileCache && packagedByFile(config.package)
    ? [compileCacheIgnored(configFile(root), 'package')]
    : [];
}

/**
 * What the `sigil` key of the manifest says wrong with itself, asked of the
 * output directory a build with no flags would use (SIG-994).
 *
 * `check`'s half of `checkExtension()`: a build asks it of the directory it was
 * actually given. A `sigil.json` that cannot be read has no directory to ask
 * about, and `checkConfig()` has already said so.
 *
 * @param found - What reading the app turned up.
 * @returns Warnings, or none.
 */
export function checkExtensionKey(found: Inspection): Diagnostic[] {
  try {
    return checkExtension(found.app, buildOutDir(found.app.root, readSigilConfig(found.app.root)));
  } catch {
    return [];
  }
}

/**
 * Writes diagnostics found after the first report, and adds them to its count.
 *
 * `build` learns where it is writing only after `reportDiagnostics()` has run,
 * and the `sigil` key is about that directory: its warning is written beside
 * the others and counted in the summary's tally, rather than being a second kind
 * of line.
 *
 * @param found - What reading the app turned up.
 * @param more - What was found since.
 * @param counts - What `reportDiagnostics()` counted.
 * @returns The count with these in it.
 */
export function reportMore(
  found: Inspection,
  more: readonly Diagnostic[],
  counts: DiagnosticCounts
): DiagnosticCounts {
  writeDiagnostics(more, { relativeTo: relativeTo(found.app), stream: process.stderr });

  return addCounts(counts, more);
}

/** How many diagnostics of each severity there are, and whether any of them stops a build. */
export interface DiagnosticCounts {
  readonly errors: number;
  readonly fatal: boolean;
  readonly warnings: number;
}

/**
 * Counts diagnostics without writing them, for a command whose format owns the output (SIG-1286).
 *
 * @param diagnostics - What was found.
 * @returns How many of each, and whether to stop.
 */
export function tally(diagnostics: readonly Diagnostic[]): DiagnosticCounts {
  return addCounts({ errors: 0, fatal: false, warnings: 0 }, diagnostics);
}

/**
 * A count with more diagnostics in it, which is all `reportMore()` does besides write them.
 *
 * @param counts - What was counted.
 * @param more - What was found since.
 * @returns The count with these in it.
 */
export function addCounts(counts: DiagnosticCounts, more: readonly Diagnostic[]): DiagnosticCounts {
  const errors = more.filter((d) => d.severity === 'error').length;

  return {
    errors: counts.errors + errors,
    fatal: counts.fatal || errors > 0,
    warnings: counts.warnings + more.length - errors,
  };
}

/** One note: the runs `writeNote()` takes. */
export type Note = readonly (TextRun | string)[];

/** What a command says about what it did that is not a diagnostic (SIG-1286). */
export interface Notes {
  /** Every note said so far, as plain words, in the order they were said. */
  readonly said: readonly string[];
  /** Says one: drawn on stderr as a note always was, and kept for the report. */
  say(...notes: readonly Note[]): void;
}

/**
 * Where a build or a package says what is not a diagnostic: a package left as an import, a
 * runtime being fetched, a sheet that kept nothing.
 *
 * Both halves, in one place, because a note has two readers and they must not drift: a terminal
 * gets it drawn the moment it is said -- a download line is only worth anything before the
 * download -- and a report gets the same words, so `--json` carries what stderr would have
 * (SIG-1286). Drawing is `writeNote()`'s, which is quiet when a format was selected, so under a
 * format nothing reaches stderr and the report holds all of it. It is kept either way, since
 * what is not drawn is what a report is for.
 *
 * @returns An empty set of notes.
 */
export function createNotes(): Notes {
  const said: string[] = [];

  return {
    said,
    say(...notes) {
      for (const note of notes) {
        writeNote(note, process.stderr);
        said.push(plainText(note));
      }
    },
  };
}

/**
 * The features this run settles, for what is judged while the app is read.
 *
 * Nothing where the file or the flag cannot be read: the command that settles
 * them reads both again, and is the one that says why.
 *
 * @param root - The app's root.
 * @param flags - The `--features` given.
 * @returns Each settled name and whether it is on.
 */
function settledBy(
  root: string,
  flags: readonly string[] | undefined
): ReadonlyMap<string, boolean> {
  try {
    return readSettled(readSigilConfig(root).features, flags).values;
  } catch {
    return new Map();
  }
}

/**
 * Where the app's commands are, and what is in them.
 *
 * Two ways in, and the order respects what the caller said: a `--commands`
 * directory is an instruction, and the entry's own `commands` is the app
 * speaking for itself.
 *
 * @param app - The app.
 * @param named - A directory the caller named, if any.
 * @param diagnostics - Where to report.
 * @returns The commands, and whether the schema is itself the command.
 */
function findCommands(
  app: DiscoveredApp,
  named: string | undefined,
  diagnostics: Diagnostic[]
): { commands: readonly ResolvedCommand[]; dir?: string; root: boolean } {
  if (named !== undefined) {
    const dir = resolve(app.root, named);
    return { commands: walkCommandDir(dir, diagnostics), dir, root: false };
  }

  const declared = readAppCommands(app);
  diagnostics.push(...declared.diagnostics);

  if (!declared.commands) {
    // only when the entry declared none at all: one it declared and this could
    // not read has already been reported, and saying it again here would get
    // the second telling wrong.
    //
    // And not when the schema carries a `run`, which is a single-command app:
    // `main()` dispatches the root, so there is nothing missing. Both halves
    // are needed -- without the `run` test an app that simply forgot its
    // `commands` builds in silence, and without this one the layout
    // `sigil new --layout single` scaffolds cannot be built at all.
    if (!declared.found && !declared.root) {
      // a getter or a method of `commands` in a shape the build does not take for
      // the schema -- a `let`, a two-argument wrapper -- is said to be there and not
      // read, rather than nothing being found in a module that spells them (SIG-738)
      diagnostics.push(
        declared.accessor
          ? {
              ...declared.accessor,
              message:
                'no "commands" found that the build reads as the schema\'s: this getter or method of "commands" is not in an object it takes for the schema, and a getter or a method cannot be read at build time in any case; write the schema\'s "commands" as an object literal or a path, pass --entry to name the module declaring the schema, or --commands to name a command directory',
              severity: 'error',
            }
          : {
              file: schemaModule(app.entry),
              message:
                'no "commands" found in this module; pass --entry to name the one declaring the schema, or --commands to name a command directory',
              severity: 'error',
            }
      );
    }
    return { commands: [], root: declared.root };
  }

  // a path is the filesystem router, which is a tree to walk; an object is the
  // app having written its commands out, which is already the tree
  if (declared.commands.kind === 'directory') {
    const { dir } = declared.commands;
    return { commands: walkCommandDir(dir, diagnostics), dir, root: false };
  }

  return { commands: declared.commands.commands, root: false };
}

/**
 * Walks a command directory, turning what cannot be walked into a diagnostic.
 *
 * A tree that cannot exist at all -- two routes claiming one name, a directory
 * that is really a package -- throws out of `resolveCommandTree()`, which is
 * right for a library and wrong for a command, where it would take the process
 * down with a trace.
 *
 * @param dir - The directory.
 * @param diagnostics - Where to report.
 * @returns Its commands, or none when it could not be read.
 */
function walkCommandDir(dir: string, diagnostics: Diagnostic[]): readonly ResolvedCommand[] {
  if (!existsSync(dir)) {
    diagnostics.push({
      file: dir,
      message: 'no command directory here; pass --commands to name one, or check the app root',
      severity: 'error',
    });
    return [];
  }

  try {
    const tree = resolveCommandTree(dir);
    diagnostics.push(...tree.diagnostics);
    return tree.commands;
  } catch (e: unknown) {
    // a refusal that names the directory it is about is located there, and not at
    // the commands directory the walk was asked about (SIG-1350)
    diagnostics.push({
      file: routeErrorPath(e) ?? dir,
      message: (e as Error).message,
      severity: 'error',
    });
    return [];
  }
}

/**
 * Writes the resolved tree, so that "why is my command not showing up" has an
 * answer that is not a guess.
 *
 * Through the framework's own `table()`, which is the toolchain being its own
 * acceptance test -- and which gets the column arithmetic right for free.
 *
 * On stdout rather than stderr, because it is data somebody asked for; the
 * diagnostics go the other way, so a tree can be piped without losing the
 * problems.
 *
 * @param commands - The tree.
 * @param root - What to write paths relative to.
 */
export function printTree(commands: readonly ResolvedCommand[], root: string): void {
  // every cell is the app's -- a name, a file, a description -- and is escaped
  // the way the summary escapes the app's name, rather than left for the table
  // to drop the control character from (SIG-457)
  const rows = [...walkTree(commands)].map(({ command: cmd, path }) => [
    `${'  '.repeat(path.length - 1)}${escapeControls(cmd.name)}${cmd.hidden ? ' (hidden)' : ''}`,
    // a namespace has no module and nothing to run, which is a thing to say
    // rather than a blank: it is the answer to half the questions this is for
    cmd.module
      ? escapeControls(displayPath(relative(root, cmd.module)))
      : `(${cmd.kind}, nothing to run)`,
    // a description's own line break is the table's to lay out, as it was
    escapeMessage(cmd.desc ?? ''),
  ]);

  if (rows.length) {
    // told stdout's colour level rather than defaulting to the process styler's.
    // They happen to be the same stream here, which is exactly why it is worth
    // saying: `supportsColor()` defaults to `process.stdout` whoever is asking,
    // so a default that is right here is right by luck and wrong the moment
    // something like this goes to stderr
    writeOut(
      `${table(rows, {
        colorLevel: reportLevel(process.stdout),
        columns: ['Command', 'Module', 'Description'],
      })}\n`
    );
  }
}

/**
 * Writes every diagnostic, and says whether any of them was fatal.
 *
 * Rendered rather than assembled: the severity is coloured and a long message
 * wraps in the column it started in, which is `report.ts`'s. To stderr, which
 * is also the stream it is laid out and coloured for -- the tree and the sizes
 * go to stdout, and the two are not the same destination.
 *
 * @param found - What reading the app turned up.
 * @returns How many of each, and whether to stop.
 */
export function reportDiagnostics(found: Inspection): DiagnosticCounts {
  const { app, diagnostics, types } = found;
  const stream = process.stderr;

  writeDiagnostics(diagnostics, { relativeTo: relativeTo(app), stream });

  if (!types.checked && types.skipped) {
    // a note rather than a diagnostic: nothing is wrong with an app that has no
    // tsconfig, and it goes through the same writer the verdict does because it
    // is the same shape of line
    writeSummary(
      [{ class: 'cli-note sigil-muted', text: `Not type-checked: ${types.skipped}` }],
      stream
    );
  }

  return tally(diagnostics);
}

/** One diagnostic as `sigil check --json` writes it: every field present, `null` where unknown. */
export interface DiagnosticRecord {
  /** One-based column, or `null`. */
  readonly column: number | null;
  /** The diagnostic's own code -- `SIGIL_...` or `TS2322` -- or `null`. */
  readonly code: string | null;
  /** The file, relative to the app and written with forward slashes. */
  readonly file: string;
  /** One-based line, or `null`. */
  readonly line: number | null;
  /** The message as the producer wrote it, a code in front of it and all. */
  readonly message: string;
  /** `error` stops a build and `warning` does not. */
  readonly severity: 'error' | 'warning';
}

/** What `sigil check` returns, and so what a selected format presents. */
export interface CheckReport {
  /** Every diagnostic, in the order the text report prints them. */
  readonly diagnostics: readonly DiagnosticRecord[];
  /** Whether nothing is fatal: the same fact the exit code carries. */
  readonly ok: boolean;
  /** Whether the type check ran, and why not when that is news. */
  readonly types: { readonly checked: boolean; readonly skipped: string | null };
}

/** A diagnostic's own code: a leading `[SIGIL_...]` or the `TS1234:` a compiler writes. */
const DIAGNOSTIC_CODE = /^(?:\[(SIGIL_[A-Z0-9_]+)\]|(TS\d+):)/;

/**
 * What reading the app turned up, as the data `sigil check` returns.
 *
 * The same diagnostics `reportDiagnostics()` writes, in the same order, with the
 * same file naming -- through `relativeTo()` and `displayPath()` -- so a report
 * and its body cannot disagree about where a problem is. The message is left as
 * the producer wrote it: JSON escapes a control character itself, so nothing
 * here reaches a terminal as one, and a newline in a message stays a newline
 * for a reader that wants the lines. Every field is present on every record,
 * `null` where it is not known, which is also what a serializer that refuses
 * `undefined` asks of data (`lossyAs()`).
 *
 * @param found - What reading the app turned up.
 * @param more - What was found after the read, which a build or a package learns as it goes
 *   (SIG-1286): the `sigil` key's warning, an addon's, a template the bundle refused. After the
 *   read's own, which is the order the text form writes them in.
 * @returns The report.
 */
export function checkReport(found: Inspection, more: readonly Diagnostic[] = []): CheckReport {
  const shown = relativeTo(found.app);
  const { checked, skipped } = found.types;
  const all = [...found.diagnostics, ...more];

  return {
    diagnostics: all.map((d) => ({
      code: DIAGNOSTIC_CODE.exec(d.message)?.slice(1).find(Boolean) ?? null,
      column: d.column ?? null,
      file: displayPath(shown(d.file)),
      line: d.line ?? null,
      message: d.message,
      severity: d.severity,
    })),
    ok: !isFatal(all),
    types: { checked, skipped: skipped ?? null },
  };
}

/**
 * How a report spells a file: relative to the app.
 *
 * Because an absolute path per line is mostly the same prefix repeated and the
 * interesting part is at the end of it. Which form the line takes is
 * `report.ts`'s: a terminal is laid out for, a pipe gets the one-line form
 * every compiler writes. One function for `reportDiagnostics()` and
 * `bundleFailure()`, so a diagnostic found before the bundle and one found
 * inside it name their file the same way.
 *
 * @param app - The app.
 * @returns The mapping `writeDiagnostics()` takes.
 */
function relativeTo(app: DiscoveredApp): (file: string) => string {
  return (file) => {
    // rolldown names a module by its real path -- measured, for a module that
    // does not parse and for an unresolved import's importer alike -- so an app
    // under a link (macOS's own temp directory is one) had its file named
    // `../../../private/var/...`. Asked of the real root only when the spelled
    // one does not hold the file, so nothing that already read right is asked
    // the file system (SIG-447)
    const real = isInside(app.root, file) ? undefined : landsAt(app.root);
    const root = real !== undefined && isInside(real, file) ? real : app.root;
    return relative(root, file) || '.';
  };
}

/**
 * What to throw when bundling an app that checked out failed.
 *
 * A `DiagnosticError` -- a template the bundle reached that cannot be
 * compiled -- is written the way `reportDiagnostics()` writes what the read
 * found, and the build then fails with the same `failure()` sentence a type
 * error gets, counting it. Anything else is passed through, since it is
 * already a sentence `main()` knows how to print -- with its message escaped on
 * the way, because `main()` prints it as it stands; see `escaped()`.
 *
 * @param found - What reading the app turned up.
 * @param counts - What `reportDiagnostics()` counted.
 * @param error - What bundling threw.
 * @returns The error to throw.
 */
export function bundleFailure(
  found: Inspection,
  counts: { errors: number; warnings: number },
  error: unknown
): unknown {
  if (!(error instanceof DiagnosticError)) {
    return escaped(error);
  }

  writeDiagnostics(error.diagnostics, {
    relativeTo: relativeTo(found.app),
    stream: process.stderr,
  });

  return failure(found, {
    errors: counts.errors + error.diagnostics.length,
    warnings: counts.warnings,
  });
}

/**
 * A failed bundle's error, with its message escaped by `escapeControls()` but
 * for a newline and a tab.
 *
 * The sentences the bundle step builds itself escape what they quote where they
 * are built, but not everything that leaves `bundleApp()` is one of them: a
 * file system error is Node's own text and quotes its path as it stands, and the
 * build makes directories under the app's root and writes into `--out`. An app
 * whose root holds a retitle sequence and a `node_modules/.sigil` that is a file
 * printed `ENOTDIR: not a directory, mkdir '.../h<ESC>]0;PWN<BEL>d/...'` raw
 * (SIG-447, found in review). So what is passed through is escaped on the way,
 * with `escapeMessage()`, `diagnosticMessage()`'s rule by name -- which a
 * sentence already escaped passes through unchanged.
 *
 * A **system error** is the exception, and it is escaped whole with
 * `escapeControls()`: Node's `ENOTDIR` is one line quoting a path, so a newline
 * in it belongs to the path, and `escapeMessage()` -- which keeps line breaks
 * for the structure rolldown's own messages have -- would let the rest of a root
 * called `h\nsrc/forged.ts:1:1: error: ...` start a line a problem matcher reads
 * as a diagnostic (SIG-552). It is told by carrying both a string `code` and a
 * string `syscall`, which Node sets on every one and rolldown sets on none: a
 * rolldown error has no `code` of its own, and the logs inside it carry a `code`
 * (`PARSE_ERROR`) but no `syscall`. `package`'s `quoting()` asks for a `code`
 * alone, which is enough where only Node's errors reach it.
 *
 * An error that is already a `CLIError` is kept, so its class survives. Any other
 * is wrapped in one, since the build reporting that it failed is a deliberate
 * report whatever Node or rolldown called the cause: it is kept as the `cause`,
 * and its `code` and `exitCode` are carried across.
 *
 * @param error - What bundling threw.
 * @returns A `CLIError`, built from a value that was not an error if need be.
 */
export function escaped(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return new CLIError(escapeMessage(String(error)));
  }

  const message = isSystemError(error)
    ? escapeControls(error.message)
    : escapeMessage(error.message);
  if (message !== error.message) {
    error.message = message;
  }

  // anything that left a bundle is a refusal the person running it is owed the
  // sentence of, and not a crash in the toolchain: a file system error the build
  // met, rolldown's own report. The original is the `cause`, so nothing it
  // carried is lost to `DEBUG=sigil:error`; its `code` and `exitCode` are kept
  if (error instanceof CLIError) {
    return error;
  }

  const { code, exitCode } = error as { code?: unknown; exitCode?: unknown };
  return new CLIError(error.message, {
    cause: error,
    ...(typeof code === 'string' && { code }),
    ...(typeof exitCode === 'number' && { exitCode }),
  });
}

/**
 * What a summary says about the utility sheet a bundle carries.
 *
 * Shared because `build` and `package` both shake and both say what it came to:
 * the count is what makes a shake visible, and a package summary without it
 * was where a sheet kept whole by a stale `dist/` went unseen.
 *
 * @param styles - What shaking came to.
 * @returns The phrase, with no punctuation of its own.
 */
export function utilityRules(styles: ShakenStyles): string {
  const base = `${styles.kept} of ${styles.total} utility rules`;
  // said only when there are some, so the phrase an app that names no variant
  // has always read is the phrase it still reads
  return styles.variants > 0 ? `${base}, plus ${styles.variants} variant rules` : base;
}

/**
 * The inlined packages that say they cannot be inlined under a runtime (SIG-1090).
 *
 * Read off `"sigil": { "external" }` in each package's own manifest -- see
 * `InlinedPackage.externalOn` -- rather than recognised by name, so that a package
 * other than `@ttylabs/pty` that loads something from where it is installed can say
 * the same thing, and rather than guessed from its code: a `createRequire()` of a
 * literal name is also how a package reaches an optional dependency it can do
 * without, and a warning about a correct build is the one thing this toolchain
 * will not print.
 *
 * @param inlined - What the bundle inlined.
 * @param runtime - The runtime the result runs on.
 * @returns Their names, as their manifests spell them, in the bundle's order.
 */
export function externalUnder(inlined: readonly InlinedPackage[], runtime: Runtime): string[] {
  return inlined.filter((pkg) => pkg.externalOn?.includes(runtime)).map((pkg) => pkg.name);
}

/**
 * Names packages the way a sentence lists them: `a`, `a and b`, `a, b and c`,
 * each escaped, because a package name is whatever its manifest says.
 *
 * @param names - The package names.
 * @returns The list.
 */
export function namePackages(names: readonly string[]): string {
  const shown = names.map((name) => escapeControls(name));
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]!;
}

/**
 * Says so when the build inlined a package that cannot work inlined under Node
 * (SIG-1090).
 *
 * `@ttylabs/pty` reaches node-pty through `createRequire()` on its first spawn, so
 * rolldown inlines the package and leaves node-pty to be resolved from wherever the
 * bundle is. That works only by accident -- an npm install that hoisted node-pty
 * next to the app -- and under pnpm, or from anywhere else, the app built cleanly and
 * died the first time it was used. So the sentence says "unless", which is true of
 * both, rather than "fails", which is true of one. Node, because that is what the executable `sigil build` writes
 * names on its first line; the same bundle run by Bun is fine, which is why this is
 * a warning rather than a refusal, and why `sigil package --runtime bun` takes it.
 *
 * A note like `emptyShakeNotes()`'s, with no file or line, for its reason: the
 * finding is about a package, not about a line the app wrote.
 *
 * A producer rather than a writer since SIG-1286, like the three beside it: a note is a
 * finding that a report carries when a format was asked for and a terminal draws when not,
 * and what says it is the command's `Notes`.
 *
 * @param inlined - What the bundle inlined.
 * @returns The note, or none.
 */
export function inlinedExternalNotes(inlined: readonly InlinedPackage[]): Note[] {
  const names = externalUnder(inlined, 'node');
  if (!names.length) {
    return [];
  }
  const one = names.length === 1;

  return [
    [
      {
        class: 'cli-warning sigil-warn',
        text: `${namePackages(names)} ${one ? 'is' : 'are'} inlined,`,
      },
      `and under Node ${one ? 'it loads' : 'they load'} a module at run time from where ${one ? 'it is' : 'they are'} installed, which no bundle carries:`,
      `the built app fails the first time it reaches ${one ? 'it' : 'one of them'}, unless that module happens to resolve from where the bundle is.`,
      `Keep ${one ? 'it' : 'them'} in dependencies and pass ${names
        // a manifest's name, as a word that pastes: npm forbids a space, a manifest does not
        .map((name) => `--external ${escapeControls(word(name))}`)
        .join(' ')}, or list ${one ? 'it' : 'them'} in "build.external" in sigil.json.`,
    ],
  ];
}

/**
 * Says what became of the native addons the bundle reached (SIG-1249).
 *
 * Two things, and both are prose about what the build did rather than a finding about the app, so
 * both are notes: a package that reaches an addon nothing carries is **left as an import**, and
 * the sentence says which, and what to write in `sigil.json` to carry its addon instead; and an
 * addon that was carried is the build machine's own, which is the one thing about a copied file
 * that is not obvious from the output directory.
 *
 * What it names a package by to carry is the one whose code loads the file, which is the name an
 * app lists -- not the platform package that holds it, which is a different one on every machine.
 *
 * @param result - What the build produced.
 * @returns The notes, in the order they are said.
 */
export function addonNotes(result: Pick<BundleResult, 'addonExternals' | 'addons'>): Note[] {
  const notes: Note[] = [];

  for (const left of result.addonExternals) {
    const files = namePackages(left.addons);
    const kinds = left.kinds.length ? ` (${left.kinds.join(', ')})` : '';
    const lists = left.loaders.map((name) => `"${escapeControls(name)}"`).join(' or ');

    notes.push([
      {
        class: 'cli-warning sigil-warn',
        text: `${escapeControls(left.package)} is left as an import:`,
      },
      `it reaches the native addon ${files}${kinds}, which no bundle can inline, so it has to be installed where the built app runs -- and installing it gets the addon for that machine.`,
      `To carry the addon in the build instead, list ${lists} in "build.addons" in sigil.json;`,
      `the copy is this machine's own, so the build then runs on ${left.kinds.length ? left.kinds.join(' and ') : 'this platform'} only.`,
    ]);
  }

  if (result.addons.length) {
    // only the ones whose header says what they are for: a file in a format this does not read
    // is an addon all the same, and the build still runs only where it loads
    const kinds = [
      ...new Set(result.addons.filter((addon) => addon.platform !== undefined).map(describeAddon)),
    ];

    notes.push([
      `Carried ${result.addons.length === 1 ? 'a native addon' : `${result.addons.length} native addons`}`,
      `(${namePackages(result.addons.map((addon) => basename(addon.file)))}) in addons/ beside the entry.`,
      `${result.addons.length === 1 ? 'It is' : 'They are'} this machine's own, so the build runs on ${kinds.length ? kinds.join(' and ') : 'this platform'} only.`,
    ]);
  }

  return notes;
}

/**
 * What the addons say wrong with the app: a package left as an import that the app does not
 * install, and a name in `build.addons` that carried nothing (SIG-1249).
 *
 * The first is the one that makes the note above true. A package left as an import is found at
 * run time in `node_modules`, and a package manager puts it there only for what is in
 * `dependencies` -- a `devDependency` is not installed for whoever installs the app -- so the
 * built app works on the machine that built it and nowhere else. It is the build's to say and not
 * `sigil check`'s: which package reaches an addon is a fact about the module graph, which only a
 * bundle builds. The second is a name that is misspelled, a package the app no longer uses, or one
 * that is in `--external` as well, and is told for the reason a `commands.json` entry naming no
 * route is: an entry that says it does something and does nothing is worth one line.
 *
 * @param result - What the build produced.
 * @param where - The app's root, and the manifest and the packages a user installs it with.
 * @returns Warnings, or none.
 */
export function addonDiagnostics(
  result: Pick<BundleResult, 'addonExternals' | 'unusedAddons'>,
  where: { installed: readonly string[] | undefined; manifest: string; root: string }
): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const left of result.addonExternals) {
    if (where.installed !== undefined && !where.installed.includes(left.package)) {
      found.push({
        file: where.manifest,
        message: `"${escapeControls(left.package)}" is left as an import because it reaches a native addon, and it is not in "dependencies", so it is not installed with the app. Add it, or list ${left.loaders.map((name) => `"${escapeControls(name)}"`).join(' or ')} in "build.addons" in sigil.json to carry the addon instead.`,
        severity: 'warning',
      });
    }
  }

  for (const name of result.unusedAddons) {
    found.push({
      file: configFile(where.root),
      message: `"build.addons" lists "${escapeControls(name)}", but no native addon is reached from it, so it carries nothing. Remove it, or check the name -- it is the package the app depends on, it may also be in "build.external", and a package that reaches it may itself be left as an import (see the note above).`,
      severity: 'warning',
    });
  }

  return found;
}

/**
 * Says so when shaking kept nothing at all.
 *
 * The count in the summary is what makes shaking visible, and a count of zero
 * is the one value it cannot speak for itself: an app that asked for the
 * utility sheet and named none of it is either carrying a call it no longer
 * uses, or naming its classes in a way the scan cannot see -- and the second is
 * exactly the unsound case, arriving as a layout that is subtly wrong with
 * nothing to point at. Both are worth a sentence, and they have the same two
 * answers.
 *
 * A note rather than a diagnostic, and no file or line, because there is
 * nothing to point at: the finding is an absence spread over the whole app, and
 * a diagnostic that named the `utilitySheet()` call would be pointing at the
 * one line that is certainly right.
 *
 * Shared because `build` and `package` shake the same way, and a packaged
 * binary can ship an empty sheet for the same reason a build does (SIG-655).
 *
 * @param styles - What shaking came to, or nothing when it did not shake.
 * @returns The note, or none.
 */
export function emptyShakeNotes(styles: ShakenStyles | undefined): Note[] {
  if (!styles || styles.kept > 0 || styles.variants > 0) {
    return [];
  }

  return [
    [
      { class: 'cli-warning sigil-warn', text: 'No utility class is named anywhere in this app,' },
      `so all ${styles.total} rules were dropped from the sheet it asked for.`,
      'If its classes are built out of values that are never literals in the source,',
      'name them in "build.safelist" in sigil.json, or pass --no-shake.',
    ],
  ];
}

/**
 * Says so, once per file, when the shake read a file without parsing it
 * (SIG-638).
 *
 * A file whose brackets nest past the shake's ceiling is never handed to the
 * parser -- `oxc-parser` segfaults on a tree that deep, and nothing catches
 * that -- so its tokens are all read as though they could be a class name. That
 * keeps more rules, never fewer, and it is invisible: the one file in review
 * that did it kept 377 of 383 rules and nothing said why the build shipped almost
 * the whole sheet. The count a summary prints is a sum and cannot name a cause.
 *
 * The cost named is what that file keeps **alone**, which is measured rather
 * than guessed and is an upper bound on what it added: the rest of the app may
 * have kept some of the same rules. `build.safelist` is not offered as a way
 * out, since it only adds rules and this is about having too many; the two that
 * work are making the file shallow enough to parse, or giving up the shake,
 * which keeps every rule.
 *
 * Each path is the app's own text and goes through `escapeControls()`: a note
 * is drawn on a canvas, which strips a control character, but a pipe is not,
 * and a file can be named anything.
 *
 * Shared because `build` and `package` shake the same files the same way, and
 * a packaged binary can ship nearly the whole sheet for the same reason a build
 * does (SIG-645).
 *
 * @param styles - What shaking came to, or nothing when it did not shake.
 * @param root - The app root, which the paths are shown relative to.
 * @returns A note per file.
 */
export function unparsedNotes(styles: ShakenStyles | undefined, root: string): Note[] {
  return (styles?.unparsed ?? []).map((file) => [
    {
      class: 'cli-warning sigil-warn',
      text: `${escapeControls(displayPath(relative(root, file.path) || file.path))} was read without parsing,`,
    },
    'because its brackets nest too deep for the parser to be trusted with.',
    `Every token in it counts as a class it might name, so on its own it keeps ${file.kept} of ${file.total} utility rules.`,
    'Flatten the file, or move its deeply nested data out of the source tree.',
    '--no-shake builds without the analysis and keeps every rule.',
  ]);
}

/**
 * What to say when an app did not check out.
 *
 * Thrown rather than written, so the exit code and the rendering are `main()`'s
 * the way they are for every other command.
 *
 * @param found - What reading the app turned up.
 * @param counts - What `reportDiagnostics()` counted.
 * @returns The error to throw.
 */
export function failure(found: Inspection, counts: { errors: number; warnings: number }): Error {
  const { errors, warnings } = counts;
  // the manifest's name is whatever the app's `package.json` says, and its root
  // whatever the file system calls it, and this sentence is printed as it stands
  // by `main()` -- the last line of every failed `check`, `build` and `package`
  // (SIG-447)
  const where = escapeControls(found.app.manifest.name ?? found.app.root);

  return new CLIError(
    `${errors} error${errors === 1 ? '' : 's'}${
      warnings ? ` and ${warnings} warning${warnings === 1 ? '' : 's'}` : ''
    } in ${where}`
  );
}

/**
 * The app and the entry it was read from, as runs a summary leads with.
 *
 * Both are the app's -- the manifest's name, the root, the entry's file -- and
 * are left as they stand: `writeSummary()` escapes every run it is handed, which
 * is the one place that covers this and every other run a summary carries
 * (SIG-457).
 *
 * Runs rather than the string this used to be, so that the name is bold and the
 * entry is dim without either carrying a sequence of its own. The entry is in it
 * because choosing one is a heuristic -- source conventions before the manifest
 * -- and a guess nobody can see is the kind that costs an afternoon.
 *
 * `failure()` still builds a plain string, and that is not an inconsistency to
 * iron out: what it returns is an `Error`, whose message is text
 * `errorHandler()` renders, and an element tree has nowhere to go inside one.
 *
 * @param app - The app.
 * @returns Its name and its entry, styled.
 */
export function appRuns(app: DiscoveredApp): TextRun[] {
  return [
    { class: 'cli-app sigil-heading', text: app.manifest.name ?? app.root },
    {
      class: 'cli-entry sigil-muted',
      text: `(${displayPath(relative(app.root, app.entry) || app.entry)}):`,
    },
  ];
}

/**
 * How many commands a tree holds, counting subcommands.
 *
 * @param commands - The tree.
 * @returns The count.
 */
export function countCommands(commands: readonly ResolvedCommand[]): number {
  return [...walkTree(commands)].length;
}

/**
 * What a summary calls what the app has, which is a count or the root.
 *
 * `0 commands` about a single-command app would be the one reading the count
 * exists to prevent: a build that compiled none when the author wrote twelve
 * and a build of an app that has none are the same sentence, and only the
 * first is a problem. So a schema that is itself the command says so.
 *
 * Shared rather than written out in each command, which is `diagnosticLocation()`'s
 * rule one file along: `check` and `build` read the same app through the same
 * pass, so they must not come to disagree about what to call what they found.
 *
 * @param found - What reading the app turned up.
 * @returns The phrase, with no punctuation of its own.
 */
export function commandsFound(found: Inspection): string {
  if (found.root) {
    return 'the root command';
  }

  const total = countCommands(found.commands);
  return `${total} command${total === 1 ? '' : 's'}`;
}

/** Where a build goes when neither a flag nor `sigil.json` says. */
export const DEFAULT_BUILD_OUT = 'dist';

/**
 * Where the guide to native addons is, for the `sigil build` and `sigil package` help to point at
 * (SIG-1264).
 *
 * The guide's page on the site, and not its file in the repository: the help text wraps at the
 * terminal's width, and the repository's address, 82 characters, was split mid-word at 80
 * columns, which is no longer a link. This one is 38. The website's generated reference sends it
 * to the page without leaving the site (`referenceLink()` in `website/src/lib/reference.ts`).
 * `native-addons-guide.test.ts` holds it to the guide's file and to an 80-column help screen.
 */
export const NATIVE_ADDONS_GUIDE: string = `${SITE_URL}/docs/native-addons`;

/**
 * Where the guide to `sigil.json` is, for the `sigil build` and `sigil package` help to point at
 * (SIG-1359).
 *
 * The site's page and not the file in the repository, for `NATIVE_ADDONS_GUIDE`'s reason: the help
 * wraps at the terminal's width and a repository address is split mid-word at 80 columns.
 * `sigil-json-guide.test.ts` holds it to the guide's file and to an 80-column help screen.
 */
export const SIGIL_JSON_GUIDE: string = `${SITE_URL}/docs/sigil-json`;

/**
 * The directory `sigil.json` sends a build to, the default included, resolved.
 *
 * What the class-evidence walk leaves out besides the directory being written,
 * because it holds a previous build's bundle -- the utility sheet as a string --
 * and reading that as source keeps every rule it kept. Both commands pass it:
 * `package` bundles into a staging directory under `node_modules` and so never
 * excluded `dist/`, and `build --out dist2` excluded `dist2` and not the `dist/`
 * an earlier `build` left.
 *
 * The build's directory and nobody else's. `package.out` holds binaries, which
 * no module pattern matches and no walk reads as evidence, while a `release/`
 * an app keeps source in -- it is an ordinary name, and nothing cleans it for an
 * app that never packages -- would lose that source's evidence, which is the
 * direction this analysis does not trade in. The binaries' `--out` is the same
 * case, and `compile.ts` stages its own work in a temp directory.
 *
 * @param root - The app's root.
 * @param config - Its `sigil.json`.
 * @returns The build's output directory.
 */
export function buildOutDir(root: string, config: SigilConfig): string {
  return resolveOut(root, config.build?.out ?? DEFAULT_BUILD_OUT);
}

/**
 * Where a build or a package writes.
 *
 * @param root - The app's root.
 * @param out - What the caller said.
 * @returns The absolute directory.
 */
export function resolveOut(root: string, out: string): string {
  return isAbsolute(out) ? out : resolve(root, out);
}

/**
 * What the built executable is called.
 *
 * The `bin` key an app already declares, since that is the name its users type.
 * A package name is the fallback, scope dropped -- `@ttylabs/cli` builds to
 * `cli.mjs` rather than to a directory called `@ttylabs`.
 *
 * @param found - What reading the app turned up.
 * @param named - What the caller said, if anything.
 * @returns The name, without an extension.
 */
export function binName(found: Inspection, named: string | undefined): string {
  if (named) {
    return named;
  }

  // what the manifest's `bin` says, before what it calls itself: a scoped
  // package's name is not its executable's -- `@ttylabs/cli` publishes `sigil`,
  // and naming the file after the package writes one the manifest does not
  // point at
  const { bin, name } = found.app.manifest;
  if (bin) {
    return bin;
  }

  return name ? (name.split('/').pop() ?? name) : 'cli';
}

/** What `clean()`, `assertCleanable()` and `assertNoBundledModule()` need to know about a build. */
export interface OutputGuard {
  /** Whether cleaning was asked for at all, which `--no-clean` turns off. */
  readonly clean: boolean;
  /** What the build reads, from `buildReads()`. */
  readonly reads: readonly string[];
  /** The app's root. */
  readonly root: string;
  /**
   * What the command writes into the output directory, relative to it -- from
   * `bundleWrites()` for a build, and the binaries' names for a package. Asked
   * only of an output directory that holds the app under `--no-clean`, which
   * is the one place a write can land on a file the build reads without the
   * directory itself being refused.
   */
  readonly writes?: readonly string[];
  /**
   * The `sigil.json` key that named the output directory, when the file did and
   * no flag did. Such a directory has to be inside the app to be emptied, since
   * a cloned repository wrote it and nobody typed it. See `assertCleanable()`.
   */
  readonly fromFile?: 'build.out' | 'package.out';
}

/**
 * Empties the output directory, refusing the ones that would hurt.
 *
 * A build that leaves the last one behind publishes the union of every build
 * ever run there -- a renamed command's chunk stays, a removed one's stays. And
 * an `--out` that is the app root, or sits above it, or holds anything the
 * build is about to read, turns a mistyped path into data loss -- see
 * `assertCleanable()`.
 *
 * What it deliberately does **not** refuse is an `--out` outside the app
 * altogether -- one somebody typed, that is; a directory `sigil.json` named is
 * refused there (SIG-1399): a sibling directory is an ordinary place to build into, and
 * `package` shipped a copy of this that refused one -- `relative()` starting
 * with `..` reads as "outside" and was treated as "above", which are different
 * things and only the second is dangerous.
 *
 * The directory is resolved once, and that one path is what is checked, tested
 * for and removed. `rmSync(resolve(out))` removes the lexically normalized
 * path, and a raw `out` of `link/../alias/src` reaches a different directory
 * through the kernel than through `resolve()` -- so asking about the raw string
 * checked one directory and removed another.
 *
 * **It runs once the module graph exists, and refuses a directory holding any
 * module in it.** `assertCleanable()` can only name what `inspect()` read, and
 * the rest of what the build reads -- a helper the entry imports, a vendored
 * module, a catalog behind a loader it cannot read -- is known only to the
 * bundle. So the removal waits for it: `sigil build` calls this from
 * `bundleApp()`'s `beforeWrite`, after rolldown has read every module and
 * before it has written anything, and `sigil package` calls it after the
 * bundle and before the binaries are compiled. `--out vendor`, with
 * `vendor/lib.mjs` imported by the entry, used to be emptied and then fail with
 * `Module not found`; it is refused with the module named. Emptying first had
 * been for the stale chunk a previous build left, which could be read back --
 * and a stale chunk the bundle reads is a module inside `out`, which is now
 * refused rather than removed.
 *
 * That refusal is `assertNoBundledModule()`, split out so `sigil package` can
 * ask it before the runtime look (SIG-1193). This function still asks it
 * before the removal, which is the call `sigil build` makes, so that command
 * is unchanged.
 *
 * An `out` that is itself a symlink is unlinked rather than emptied, which is
 * what `rmSync()` does with one, so nothing behind it is lost and nothing is
 * asked about it.
 *
 * @param out - The output directory.
 * @param guard - The app, what the build reads, and whether to clean.
 * @param modules - The physical path of every module in the graph.
 * @throws If the directory holds the app itself, anything the build reads, or
 * any module in the graph.
 */
export function clean(out: string, guard: OutputGuard, modules: readonly string[]): void {
  const target = resolve(out);

  const removed = assertCleanable(target, guard);

  if (!guard.clean || !existsSync(target)) {
    return;
  }

  // the removal stays guarded by the same question. `sigil package` also asks
  // it before the runtime look, which may fetch (SIG-1193)
  assertNoBundledModule(target, guard, modules);

  rmSync(removed, { force: true, recursive: true });
}

/**
 * Refuses an output directory that holds a module from the bundle's graph,
 * without emptying it (SIG-1193).
 *
 * Split out of `clean()` the way `assertCleanable()` was. The graph does not
 * exist until the bundle has run, so this cannot join the pre-flight, and
 * leaving it until the removal meant `sigil package`'s runtime look -- which
 * fetches -- ran first. A runtime lost during the bundle and an `--out`
 * holding such a module then downloaded, or failed the download, instead of
 * giving this refusal. `sigil package` asks it before that look. `clean()`
 * still asks it before the removal, which is what `sigil build` calls.
 *
 * Nothing is asked when cleaning is off, when the directory is not there, or
 * when it is a symlink. Those are the cases `clean()` does not treat as a
 * directory of source: a symlink is unlinked, and what it points at stays.
 *
 * @param out - The output directory.
 * @param guard - Whether cleaning was asked for, and the app's root, which a
 * module is named relative to.
 * @param modules - The physical path of every module in the graph.
 * @throws If the directory holds one of them.
 */
export function assertNoBundledModule(
  out: string,
  guard: OutputGuard,
  modules: readonly string[]
): void {
  if (!guard.clean) {
    return;
  }

  const target = resolve(out);
  if (!existsSync(target) || lstatSync(target).isSymbolicLink()) {
    return;
  }

  const removed = landsAt(target);
  const module = modules.find((m) => m === removed || isInside(removed, m));
  if (module === undefined) {
    return;
  }

  // escaped where the sentence is built, because it reaches the reader
  // through `bundleApp()`'s refusal as it stands, and both paths are names
  // the app and the command line chose (SIG-447)
  const named = escapeControls(displayPath(relative(landsAt(guard.root), module) || module));
  const shown = escapeControls(displayPath(target));
  throw new CLIError(
    (module === removed
      ? `Refusing to remove ${shown}, which is ${named}, a module the app is built from. `
      : `Refusing to empty ${shown}, which holds ${named}, a module the app is built from. `) +
      `Name a directory that holds none of the app's source.`
  );
}

/**
 * What a build writes into its output directory, relative to it: the entry
 * named after the executable, its sourcemap, and the chunk directory -- the
 * names `bundleApp()` gives rolldown. Both module extensions, because the
 * bundle `package` embeds for Node is CommonJS.
 *
 * @param name - What the built executable is called, from `binName()`.
 * @param compileCache - Whether the executable is a launcher, which moves the bundle to
 *   `<name>.app.mjs` (SIG-1347).
 * @returns The names.
 */
export function bundleWrites(name: string, compileCache = false): readonly string[] {
  return [
    ...['mjs', 'cjs'].flatMap((ext) => [`${name}.${ext}`, `${name}.${ext}.map`]),
    ...(compileCache ? [appFile(name), `${appFile(name)}.map`] : []),
    'chunks',
  ];
}

/**
 * Whether removing `out` removes `target`: `out` is `target`, or a directory
 * above it.
 *
 * `isInside()` is the path rule, and this adds only the one thing it leaves
 * out on purpose: the path itself. SIG-246 is why the rule is asked of
 * `relative()` -- a prefix test let `/` and `C:\` through and reached
 * `rmSync('/', { recursive: true })` -- and the reasoning lives with
 * `isInside()` now rather than in a second copy of it here. The same-path
 * half is asked of `relative()` too rather than by comparing strings, so that
 * `c:\users\me\app` is the app at `C:\Users\me\app` on Windows.
 *
 * This is arithmetic on spellings, so it answers for the path as written and
 * not for what is on disk under it: a symlinked ancestor, or a different case
 * on a case-insensitive volume, is `heldFile()`'s to see.
 *
 * The path module is a parameter so both platforms' semantics can be asked on
 * one machine; everything that is not a test takes the host's.
 *
 * @param out - The output directory.
 * @param target - What might be under it.
 * @param path - The path semantics to ask with.
 * @returns `true` if `out` is `target` or an ancestor of it.
 */
function holds(out: string, target: string, path: typeof nodePath = nodePath): boolean {
  return (
    path.relative(path.resolve(out), path.resolve(target)) === '' || isInside(out, target, path)
  );
}

/**
 * Whether emptying `out` would take the app at `root` with it: `out` is the
 * app root or any directory above it, the filesystem root included.
 *
 * @param out - The output directory.
 * @param root - The app's root.
 * @param path - The path semantics to ask with.
 * @returns `true` if `out` is the app root or an ancestor of it.
 */
export function holdsApp(out: string, root: string, path: typeof nodePath = nodePath): boolean {
  return holds(out, root, path);
}

/**
 * Everything the build reads that is the app's own, which is everything
 * emptying the output directory must not take.
 *
 * The entry, every command module the walk found, every existing file a
 * catalog loader on the entry names by a literal `import()` -- parsed as a
 * catalog or not, since the bundle imports it either way -- the command
 * directory itself, the manifest, `sigil.json` or `sigil.jsonc`, and the `tsconfig.json`
 * the type check uses -- plus an executable `--bin` named. Files before the
 * directory, so that a refusal names a file somebody recognises rather than
 * the directory they typed.
 *
 * What it cannot list is a module only the bundle finds -- a helper the entry
 * imports, a catalog behind a loader that is not a literal `import()`,
 * `node_modules` -- because the module graph does not exist until rolldown
 * builds it, and the clean runs before that so that a stale chunk cannot be
 * read back. Cleaning such a directory still empties it and the build fails
 * after; under `--no-clean` nothing is removed, and a write that would land on
 * such a module is refused by the bundle itself (`sigil:own-source` in
 * `build/bundle.ts`), which is the one place the graph is known before
 * anything is written. The list is everything `inspect()` has already read,
 * which is what is knowable before the bundle.
 *
 * @param found - What reading the app turned up.
 * @param bin - An executable of the app's own, when one was named.
 * @returns Absolute paths, each of which exists.
 */
export function buildReads(found: Inspection, bin?: string): readonly string[] {
  const { root } = found.app;
  const files = [
    found.app.entry,
    // read for the schema, and a file the build reads is one it must not clean
    schemaModule(found.app.entry),
    ...modulesOf(found.commands),
    ...found.catalogFiles,
    join(root, 'package.json'),
    ...CONFIG_FILES.map((name) => join(root, name)),
    // the one `typeCheck()` uses, which is always the root's -- see
    // `typecheck.ts` for why it never walks up
    join(root, 'tsconfig.json'),
    ...(bin === undefined ? [] : [bin]),
    ...(found.commandDir === undefined ? [] : [found.commandDir]),
  ];

  return [...new Set(files.map((file) => resolve(file)))].filter((file) => existsSync(file));
}

/**
 * Every module in a tree, depth first.
 *
 * @param commands - The tree.
 * @returns The modules, in tree order.
 */
function modulesOf(commands: readonly ResolvedCommand[]): string[] {
  return commands.flatMap((cmd) => [
    ...(cmd.module === undefined ? [] : [cmd.module]),
    ...modulesOf(cmd.commands),
  ]);
}

/**
 * Which of `reads` removing `out` would take with it, asked two ways.
 *
 * By spelling, through `holds()`, which is what catches `--out src` and its
 * relatives: a relative `out`, a trailing separator and `..` segments are all
 * gone by the time `resolveOut()` and `resolve()` hand it over, and on Windows
 * `relative()` already compares the way that filesystem does.
 *
 * And by **identity**, which is what the spelling cannot see. `rmSync()`
 * follows every symlink on the way to `out` and none at it, so an `out` under
 * a symlinked directory removes what the link points at, and on a
 * case-insensitive volume `--out SRC` removes `src` while `relative()` calls
 * them strangers -- macOS's default, measured. So `out` is `lstat`ed, which is
 * exactly what `rmSync()` decides by, and compared by device and inode with
 * every directory above each file, walked both from the path the build reads
 * and from the real path behind it. An `out` that is itself a symlink to the
 * source is therefore **not** refused, and correctly: removing it unlinks the
 * link and leaves its target alone, measured too. An `out` that does not exist
 * yet cannot hold a file that does, so it is asked only by spelling.
 *
 * An inode of `0` is a file system that does not have them, where identity
 * says nothing and the spelling is all there is.
 *
 * @param out - The output directory.
 * @param reads - What the build reads.
 * @returns The first file `out` would take, and whether `out` is that file.
 */
export function heldFile(
  out: string,
  reads: readonly string[]
): { file: string; same: boolean } | undefined {
  // resolved once, so the spelling and the identity are asked of the same path
  // `clean()` removes
  const path = resolve(out);

  for (const file of reads) {
    if (holds(path, file)) {
      return { file, same: relative(path, resolve(file)) === '' };
    }
  }

  const target = statOf(path, lstatSync);
  if (!target || target.ino === 0n) {
    return undefined;
  }

  // one walk per directory however many files share it: a directory already
  // asked about did not match, and neither did anything above it
  const asked = new Set<string>();

  for (const file of reads) {
    for (const start of new Set([resolve(file), landsAt(file)])) {
      for (let dir = start; !asked.has(dir); dir = dirname(dir)) {
        asked.add(dir);
        const stats = statOf(dir, statSync);
        if (stats && stats.dev === target.dev && stats.ino === target.ino) {
          return { file, same: dir === start };
        }
        if (dirname(dir) === dir) {
          break;
        }
      }
    }
  }

  return undefined;
}

/**
 * A path's identity, or nothing when it cannot be asked.
 *
 * @param path - The path.
 * @param read - `lstatSync` for what `rmSync()` removes, `statSync` for what
 * a path reaches.
 * @returns Its stats, in `bigint` so a 64-bit inode survives.
 */
function statOf(path: string, read: typeof lstatSync | typeof statSync): BigIntStats | undefined {
  try {
    return read(path, { bigint: true, throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

/**
 * Refuses an output directory that must not be emptied or built into, without
 * emptying any.
 *
 * Split out of `clean()` so it can be asked in a pre-flight, which is where it
 * belongs: it reads nothing but the paths it is given and the stats of what
 * they name, and leaving it until the removal meant a run doomed by its own
 * `--out` did all the expensive work first. Measured on CI, where
 * `sigil package --out <the app root>` **fetched a 90 MB runtime** before
 * refusing.
 *
 * The `existsSync` that guards the removal deliberately does not guard this. A
 * directory that is not there cannot be destroyed, so `clean()` skips it -- but
 * an `--out` naming the app root is a mistake whether or not the directory
 * exists yet, and reporting it only sometimes is worse than either.
 *
 * The second refusal is an `--out` holding anything the build reads:
 * `--out src` passed the first because `src` is below the app rather than
 * above it, and `rmSync()` took the source before rolldown failed on the entry
 * it was about to read (SIG-350). It is asked **whether or not cleaning was**,
 * because `--no-clean` into the source is the same mistake arriving later: the
 * bundle is written over it instead, and `--out src --no-clean` replaced an
 * entry called `src/<bin>.mjs` with the minified bundle and reported success.
 * A directory of source is never an output directory, so the message offers no
 * `--no-clean`.
 *
 * The one place `--no-clean` still means something is the app root and above,
 * which is the escape hatch the first refusal names: `--out . --no-clean` puts
 * the executable beside the manifest, and refusing it because the root holds
 * `package.json` would take the hatch away. There, what is refused is a write
 * that lands on something the build reads -- `guard.writes`, joined to `out`.
 *
 * The third is for a directory `sigil.json` named (SIG-1399): to be emptied it
 * has to be inside the app, by real path, or a cloned repository's file could
 * delete any directory its reader can write. A flag is somebody's own words and
 * is not held to it.
 *
 * @param out - The output directory.
 * @param guard - The app, what the build reads and writes, and whether to clean.
 * @returns The path to remove, which for a directory the file named is the
 * real one that was checked.
 * @throws If the directory holds the app itself and is to be emptied, if it
 * holds anything the build reads, if a write would land on one, or if the file
 * named it and it is outside the app.
 */
export function assertCleanable(out: string, guard: OutputGuard): string {
  const target = resolve(out);
  const { clean: wanted, reads, root } = guard;

  // a removal stops at the last link and a write goes through it, so a build
  // that only writes is asked about where its writes land as well as about the
  // path it was given: `--out outlink --no-clean`, with `outlink` a link to
  // `src`, wrote the bundle over the source while `lstat` saw only the link
  const landing = wanted ? target : landsAt(target);

  if (holdsApp(target, root) || (!wanted && holdsApp(landing, landsAt(root)))) {
    if (wanted) {
      throw new CLIError(
        `Refusing to empty ${escapeControls(displayPath(target))}, which holds the app itself. ` +
          `Name a directory inside it, or pass --no-clean.`
      );
    }

    // not emptied, so only what is written can hurt -- including through a
    // link, which a `<bin>.mjs` that is a symlink to the entry would be
    for (const name of guard.writes ?? []) {
      const write = join(target, name);
      const held = heldFile(write, reads) ?? heldFile(landsAt(write), reads);
      if (held) {
        throw new CLIError(refusal(write, held, root, false));
      }
    }
    return target;
  }

  const held = heldFile(target, reads) ?? (wanted ? undefined : heldFile(landing, reads));
  if (held) {
    throw new CLIError(refusal(target, held, root, wanted));
  }

  return wanted && guard.fromFile !== undefined ? insideApp(target, root, guard.fromFile) : target;
}

/**
 * Holds a directory `sigil.json` named to the app (SIG-1399).
 *
 * What is asked about is what `rmSync()` would remove: every link on the way is
 * followed and one at the end is not, since removing that unlinks it. So a
 * `dist` that is itself a link is removed as the link it is, wherever it points,
 * while `link/sub` is asked about where `link` leads. The app's root is compared
 * by real path too, so an app reached through a link is inside itself.
 *
 * It asks `physicalPath()` and not `landsAt()`, which answers with the spelling
 * where the file system cannot resolve a path: here that would pass a link out of
 * the app that `realpath` refused and the kernel follows. So a directory that is
 * there and cannot be resolved is refused. One that is not there (under a file, a
 * link loop) has nothing to remove, and is left to the build's own error.
 *
 * @param target - The output directory, resolved.
 * @param root - The app's root.
 * @param key - The key that named it.
 * @returns The real path to remove, or `target` where there is nothing to remove.
 * @throws If that path is not inside the app's, or cannot be learned.
 */
function insideApp(target: string, root: string, key: 'build.out' | 'package.out'): string {
  const [flag, shown] = [
    key === 'build.out' ? '--out ./dist' : '--out ./release',
    escapeControls(displayPath(target)),
  ];
  const refuse = (why: string): CLIError =>
    new CLIError(
      `Refusing to empty ${shown}, ${why}. "${key}" in ${basename(configFile(root))} may only ` +
        `name a directory inside the app; pass --out to name one yourself, such as ${flag}.`
    );

  let removed: string;
  try {
    removed = statOf(target, lstatSync)?.isSymbolicLink()
      ? join(physicalPath(dirname(target)), basename(target))
      : physicalPath(target);
  } catch {
    // asked of `lstat`, which is what `rmSync()` removes by
    if (statOf(target, lstatSync) === undefined) {
      return target;
    }
    throw refuse('which cannot be resolved to a real path');
  }

  if (isInside(landsAt(root), removed)) {
    return removed;
  }

  const real = removed === target ? '' : ` ${escapeControls(displayPath(removed))} on disk and`;
  throw refuse(`which is${real} outside the app`);
}

/**
 * What a refusal of a path holding something the build reads says.
 *
 * @param path - The path that would have been removed or written.
 * @param held - What it holds, from `heldFile()`.
 * @param root - The app's root, which the file is named relative to.
 * @param removing - Whether the path was to be removed rather than written.
 * @returns The message.
 */
function refusal(
  path: string,
  held: { file: string; same: boolean },
  root: string,
  removing: boolean
): string {
  // both escaped, for the reason `clean()`'s are
  const file = escapeControls(displayPath(relative(root, held.file) || held.file));
  const shown = escapeControls(displayPath(path));
  const what = held.same
    ? `${removing ? 'remove' : 'write over'} ${shown}, which is ${file}`
    : `${removing ? 'empty' : 'build into'} ${shown}, which holds ${file}`;

  return `Refusing to ${what}, and the build reads it. Name a directory that holds none of the app's source.`;
}
