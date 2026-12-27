/**
 * Stage five: one process in, zero dependencies out.
 *
 * rolldown, with the runtime inlined and everything unreached shaken out. What
 * comes out is a directory of ES modules that import nothing but each other and
 * node builtins.
 *
 * ## The dependency question, which is three questions
 *
 * `@ttylabs/sigil` has no dependencies and that is a hard constraint.
 * `@ttylabs/cli` is a devDependency of the app, like `tsc`, so it may depend on
 * a bundler and a parser. And what this *emits* depends on nothing, because the
 * runtime has nothing to bring and a bundler is a compiler rather than a
 * runtime -- nothing it writes imports it, exactly as nothing `tsc` writes
 * imports TypeScript.
 *
 * ## Chunks, because the deferral is the point
 *
 * A command is reached by `load: () => import('./commands/build.js')`, and a
 * literal specifier inside a dynamic import is the one thing a bundler can see,
 * follow and split on. So each command becomes its own chunk and `mycli --help`
 * loads the entry, the parser and the help renderer and no command bodies at
 * all. Flattening to a single file would undo the whole reason the tree is
 * lazy.
 *
 * ## The generated entry is a real file
 *
 * It could be a virtual module, and a real one is worth the temporary
 * directory: a build that produces something surprising is one somebody has to
 * read, and `node_modules/.sigil/` is both conventional for generated build
 * input and ignored by every repository already.
 */

import {
  addonPlugin,
  addonsBesidePlugin,
  ExternalizeAddons,
  InstallHook,
  type Addon,
  type AddonExternal,
  type BuiltHookPlan,
} from './addons.ts';
import { type ExtensionPlan, planExtensions } from './bundled-extensions.ts';
import {
  compileTemplates,
  TemplateCompileError,
  templateDiagnostics,
} from './compile-templates.ts';
import { RUNTIMES, type Runtime } from './compile.ts';
import {
  byLocation,
  DiagnosticError,
  displayPath,
  escapeMessage,
  type Diagnostic,
} from './diagnostic.ts';
import { landsAt, RUNTIME, type DiscoveredApp } from './discover.ts';
import { escapeChunks } from './escape-chunks.ts';
import { EXTENSION_FILE, SHARED_EXTENSION_FILE } from './extension.ts';
import { featurePlugins, type FeaturePlugins } from './feature-plugins.ts';
import { featuresDefine, settleTree } from './features.ts';
import { generateBin, generateExtension, specifier, type GenerateBinOptions } from './generate.ts';
import { nameRestorer } from './keep-names.ts';
import { appFile, generateLauncher } from './launcher.ts';
import { carriedAddons, runtimeNeeds } from './native-packages.ts';
import { MODULE_RE, parses, parseTree } from './parse-module.ts';
import { findSchema, schemaModule } from './schema-module.ts';
import {
  createShaker,
  STYLE_MODULE,
  shakeStyles,
  type ShakenSheet,
  type Shaker,
  type UnparsedFile,
} from './shake.ts';
import { startupChunk } from './startup-chunk.ts';
import { TAG_MODULE } from './templates.ts';
import type { ResolvedTree } from './tree.ts';
import { importsCheckFunction, updateCheckDefine, UPDATE_CHECK_SPECIFIER } from './update-check.ts';
import { walk } from './walk.ts';
import { CLIError } from '@ttylabs/sigil';
import { ansiMatcher } from '@ttylabs/sigil/ansi';
import { realPathOf } from '@ttylabs/sigil/config';
// aliased because `escapeChunks()` is the pass over the bundle's bytes, which is
// not the same rule as escaping a value for a message
import { escapeControls as escapeValue } from '@ttylabs/sigil/error-handler';
import type { BakedUpdateConfig } from '@ttylabs/sigil/internal/toolchain';
import { isInside } from '@ttylabs/sigil/paths';
import { byCodeUnit, escapeRegExp } from '@ttylabs/sigil/reference';
import { COMPONENT_NAMES } from '@ttylabs/sigil/renderer';
import { isSgr } from '@ttylabs/sigil/wrap';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Plugin, RolldownLog, RolldownOutput } from 'rolldown';

/**
 * Where a build's generated entry goes, relative to the app.
 *
 * The *parent* of a per-build directory rather than the directory itself, which
 * is the fix for a defect worth stating: this used to be the whole path, so
 * every build of one app wrote the same `entry.mjs`. Two builds of one app at
 * once is ordinary -- two terminals, or a script producing two `--out`
 * directories -- and the result was not a flaky failure but a **silently wrong
 * bundle**: measured, two concurrent builds differing only in `--commands`
 * baked the same tree into both outputs, four runs out of four, with whichever
 * wrote last winning for both. Exit 0, nothing said.
 *
 * It has to be inside the app, which is why this is a subdirectory rather than
 * somewhere neutral. The entry does `import { main } from '@ttylabs/sigil'`,
 * which resolves by walking up from the file, and it reaches the app's own
 * modules relatively -- `generate.ts` computes those with `relative(from, ...)`,
 * so the depth is derived rather than assumed and a deeper directory costs
 * nothing there.
 */
export const WORK_DIR: string = join('node_modules', '.sigil');

/**
 * A generated entry and the directory made for it.
 *
 * Both, because the directory is this build's alone and has to be removed again
 * -- carrying only the file would leave the caller taking `dirname()` of it and
 * trusting that to be a directory nothing else is in.
 */
interface GeneratedEntry {
  /** The per-build directory, which the caller removes. */
  readonly dir: string;
  /**
   * The module a host mounts, beside the entry, when the build was asked for
   * one (SIG-994).
   */
  readonly extension?: string;
  /** The entry module inside it. */
  readonly file: string;
}

/** The rolldown entry name the module a host mounts is built under. */
const EXTENSION_ENTRY = 'extension';

/** How to bundle. */
export interface BundleOptions {
  /** The app. */
  readonly app: DiscoveredApp;
  /**
   * Called with the physical path of every module in the graph once the bundle
   * is built and before anything is written to `out`. Throwing refuses the
   * build with that message and nothing is written.
   *
   * It is where `sigil build` empties its output directory: the graph is what
   * says whether `out` holds a module only the bundle reads, and it does not
   * exist until now. See `clean()` in `commands/_inspect.ts`.
   */
  readonly beforeWrite?: (modules: readonly string[]) => void;
  /** What the built executable is called, without an extension. */
  readonly binName: string;
  /**
   * Whether to write the module a host mounts as well, as `extension.mjs`.
   *
   * It is the generated entry split in two: the schema's half, which exports
   * a function returning it and runs nothing, and the executable, which imports
   * that and calls `main()`. Two rolldown inputs, so the commands and the
   * runtime are shared chunks and not two copies (SIG-994).
   *
   * Refused with `bin`, whose entry calls `main()` itself and has no schema to
   * export, and with `form: 'cjs'`, which is one file and which an extension
   * is not: extensions stay outside packaged binaries.
   */
  readonly extension?: boolean;
  /**
   * Build the shared form of the extension and nothing else: `extension.shared.mjs`, the
   * same schema with `@ttylabs/sigil` left as an import for a host to resolve to its own
   * copy (SIG-1013).
   *
   * A second pass over the same app rather than a third entry of the first, because an
   * `external` is the whole bundle's: one graph cannot hold the runtime inlined for the
   * executable and left out for the module. It writes beside what the first pass wrote and
   * so is given no `beforeWrite` -- that is where the output directory is emptied -- and
   * its `bin` in the result is the shared module, which is not an executable. Needs
   * `extension`, and is refused with `bin` and `form: 'cjs'` for the reasons it is.
   */
  readonly shared?: boolean;
  /**
   * What a crash prints in the built app, from `"crashes"` in `sigil.json`.
   *
   * Baked into the generated entry's schema beneath the app's own
   * `settings.crashes`. Absent is `'message'`, which is the point of baking
   * anything: a built app is not a source run.
   */
  readonly crashes?: 'message' | 'stack';
  /**
   * Whether the executable is a launcher that turns Node's compile cache on and then imports the
   * bundle, from `"compileCache"` in `sigil.json` (SIG-1347). Off by default, and with it off the
   * output is the bytes it always was.
   *
   * The bundle is then written beside the executable as `<name>.app.mjs`, because the cache
   * holds only the modules compiled after `enableCompileCache()` is called and the bundle is
   * compiled before anything in it runs. See `launcher.ts`. Not offered to a bundle that is not
   * an ES module executable: `form: 'cjs'` is one script a Node single executable embeds, and the
   * shared form of an extension is a module a host imports.
   */
  readonly compileCache?: boolean;
  /**
   * The locale the built app falls back on, from `"locale"` in `sigil.json`.
   *
   * Written into the generated schema as `defaultLocale`, beside the version,
   * because the runtime has no way to read a config file at startup. A
   * `defaultLocale` the app's own schema declares wins over it, and absent
   * leaves whatever the schema said.
   */
  readonly defaultLocale?: string;
  /** An executable of the app's own, bundled instead of a generated one. */
  readonly bin?: string;
  /**
   * Packages to leave as imports rather than inline.
   *
   * The zero-dependency promise is about what *sigil* adds, and this is the
   * one thing that can break it, so it is explicit and it is reported. What
   * forces it is a **native binding**: a package like `oxc-parser` or
   * `rolldown` is JavaScript around a `.node` file, and no bundler inlines a
   * `.node`. Its JavaScript resolves perfectly well, gets inlined, and then
   * looks for a binary beside a file that is no longer there -- so the build
   * reports success and the executable dies the first time it is used.
   *
   * An app that names one is saying its bundle is not self-contained, which is
   * a true thing to say about an app with a native dependency and a lie about
   * any other.
   */
  readonly external?: readonly string[];
  /**
   * Which module form the bundle comes out as. `esm` by default.
   *
   * `esm` is what every app ships and the only thing `sigil build` produces:
   * an entry plus a chunk per command, reached by the `import()` the generated
   * tree carries.
   *
   * `cjs` exists for one consumer -- `sigil package --runtime node`, because a
   * Node single executable runs its embedded main script as CommonJS and cannot
   * `import()` anything at all. It is one file rather than an entry and chunks,
   * since a SEA has nowhere to put a chunk, and its generated entry wraps the
   * schema's resolution and the `main()` call in an async function, because
   * CommonJS cannot hold a top-level `await`.
   *
   * It is not offered as a build output, and that is deliberate: a `.cjs`
   * written into `dist/` is a thing somebody would run directly, where the
   * reason it exists is that something is about to embed it.
   */
  readonly form?: 'cjs' | 'esm';
  /** Where the bundle goes. */
  readonly out: string;
  /**
   * Other directories holding a previous bundle of this app -- the configured
   * build output, in practice -- which the class-evidence walk leaves out
   * alongside `out`.
   *
   * `out` alone was the exclusion, and it is the wrong one for every caller but
   * a `sigil build` into its configured directory: `sigil package` bundles into
   * a staging directory under `node_modules`, and `sigil build --out dist2`
   * into `dist2`, so an earlier build's `dist/` was walked as source -- and it
   * holds the utility sheet as a string, so it is evidence for every rule it
   * kept. Measured on the `styled` fixture: 25 of 383 with no `dist/`, 58 with
   * a shaken one and 383 with an unshaken one, for an app whose source names
   * 25. Whoever knows the app's configuration says what these are; this
   * function only knows where it is writing.
   */
  readonly outputs?: readonly string[];
  /**
   * Utility classes the shake keeps whatever the app's source says.
   *
   * Ignored when `shake` is off, for the reason a flag that only matters
   * beside another flag is confusing rather than clever: there is nothing for
   * a safelist to be an exception to once nothing is being dropped.
   */
  readonly safelist?: readonly string[];
  /**
   * Whether to shake the utility sheet. On by default.
   *
   * See `shake.ts` for what that means and for why it is only the utility
   * sheet. It is also what ships a utility variant (`focus:border-green`): the
   * rules the source names are generated on top of the base set, and with the
   * shake off the sheet is the base set whole, which holds none.
   */
  readonly shake?: boolean;
  /**
   * Whether to write sourcemaps. On by default.
   *
   * The first thing anybody debugging a built app wants, and nothing to
   * whoever never opens one -- at run time. What it is not free of is *size*:
   * they are several times the minified code they describe, and a package
   * publishing its `dist` publishes them. So an app that ships its bundle
   * rather than debugging it can say no.
   */
  readonly sourcemap?: boolean;
  /**
   * Carry each native addon the graph reaches, for the runtime a binary is made with (SIG-1246).
   *
   * Set by `sigil package` and by nothing else. Without it a `.node` file is what it always was --
   * a module rolldown cannot load, which fails the build and is what `external` is for -- because
   * `sigil build` writes a directory of modules and an addon in it has nowhere to be. With it, each
   * addon becomes a module that loads it from inside the binary, and what the bundle holds is on
   * `BundleResult.addons`. See `addons.ts`.
   */
  readonly addons?: Runtime;
  /**
   * Whether the binary carries a native addon for some target and so hooks the module loader
   * (SIG-1258), which `addons` needs and `sigil build` has no use for. The entry then installs the
   * hook before any module runs, and a Node bundle's `require` is wrapped to ask it.
   */
  readonly addonHook?: boolean;
  /**
   * The packages whose native addons `sigil build` copies beside the output, from `build.addons`
   * in `sigil.json` (SIG-1249). Ignored with `addons`, which carries every addon there is.
   *
   * Without either, nothing is carried and a package that reaches an addon is left as an import --
   * the same answer a package nobody listed gets. `BundleResult.addonExternals` says which.
   */
  readonly carryAddons?: readonly string[];
  /**
   * What the built app's loader hook is given (SIG-1261). `bundleApp()` makes it: the addons of
   * `carryAddons` are known up front, and what the inlined packages declare only once a pass has
   * seen the graph, so a caller leaves it out. Ignored with `addons`, whose binary has its own hook.
   */
  readonly hook?: BuiltHookPlan;
  /**
   * The features this build settles (SIG-1367), by name: `true` is on, `false` is off.
   *
   * A settled-off command is left out of the tree that is baked, with its subtree, so its routed
   * module is never reached; a settled-on one loses its gate. The names reach the built runtime
   * as a `define`, which is what makes them fixed there. Only `sigil build` passes any: see
   * `features.ts`.
   */
  readonly features?: ReadonlyMap<string, boolean>;
  /** The tree to bake into the generated entry. */
  readonly tree: ResolvedTree;
  /**
   * What the app's update check looks at, and whether it has a runtime to
   * spawn.
   *
   * Reaches `check()` as a `define` rather than through the generated entry,
   * because `check()` is a library function an app calls wherever it likes
   * and has no schema in its hand -- which is where the version and the
   * default locale go. See `update-check.ts`.
   */
  readonly updateCheck?: BakedUpdateConfig;
}

/**
 * When a file the build wrote is loaded.
 *
 * - `entry` -- it is the executable.
 * - `startup` -- the executable imports it statically, directly or through
 *   another such chunk, so it loads every time the executable does: `--help`
 *   pays for it as surely as for the entry.
 * - `dynamic` -- nothing on that path imports it, so it is reached only through
 *   a dynamic `import()`, **the runtime's own included**. That is a claim about
 *   how it is reached and not about how often: `main()` imports its parser and
 *   its topic table that way on every run, and help, the theme and the output
 *   formats on every `--help`, so a `dynamic` chunk may well load every time.
 *   What it does say is that nothing loads it before something asks. An asset,
 *   such as a sourcemap, is never loaded by the executable at all, and is
 *   `dynamic` too, which is the one answer the column has for "not on the
 *   static path".
 *
 * It was `lazy`, and that word claimed the "how often" this cannot know: it
 * labelled a 31.8 kB parser chunk that loads on every run as one a command had
 * to ask for -- the same mislabelling `startup` was introduced to fix, arriving
 * through the runtime's imports instead of the app's. Proving which dynamic
 * imports `main()` always reaches would mean reading the runtime's control
 * flow out of a minified bundle, where what it reaches depends on argv, so the
 * label says what the graph proves instead.
 */
export type ChunkLoads = 'dynamic' | 'entry' | 'startup';

/** One file the build wrote. */
export interface BuiltChunk {
  /** When it is loaded. See `ChunkLoads`. */
  readonly loads: ChunkLoads;
  /** Its name inside the output directory. */
  readonly name: string;
  /** Its size in bytes. */
  readonly size: number;
}

/** One package the bundle inlined, and what it came to. */
export interface InlinedPackage {
  /** How many bytes of the rendered output came from it. */
  readonly bytes: number;
  /** What the package calls itself. */
  readonly name: string;
  /**
   * The runtimes under which the package says it cannot be inlined, from
   * `"sigil": { "external": [...] }` in its manifest (SIG-1090). Absent when it
   * says nothing, which is every package but one that loads something at run time
   * from where it is installed -- `@ttylabs/pty`, whose Node half reaches node-pty
   * through `createRequire()`, which no bundler follows.
   */
  readonly externalOn?: readonly Runtime[];
}

/** What the nearest manifest above a module says, as `inlinedPackages()` asks it. */
interface Owner {
  /** The directory that holds the manifest. */
  readonly directory: string;
  readonly name: string;
  readonly externalOn: readonly Runtime[];
}

/** What shaking the utility sheet came to. */
export interface ShakenStyles {
  /** How many utilities survived. */
  readonly kept: number;
  /** How many utilities there were. */
  readonly total: number;
  /** The files the scan read open on both ends because they nest too deep to parse (SIG-638). */
  readonly unparsed: readonly UnparsedFile[];
  /** How many variant-qualified rules (`focus:border-green`) the app named, on top. */
  readonly variants: number;
}

/** What the build produced. */
export interface BundleResult {
  /**
   * The packages left as imports because they reach a native addon that nothing carries, and what
   * each reaches (SIG-1249). Already in `external`. Empty when the bundle carries every addon it
   * reaches -- always, for a binary.
   */
  readonly addonExternals: readonly AddonExternal[];
  /**
   * The native addons the bundle carries: all of them in a binary, when `BundleOptions.addons`
   * asked for them (SIG-1246), and in a directory the ones `BundleOptions.carryAddons` names
   * (SIG-1249).
   */
  readonly addons: readonly Addon[];
  /**
   * The packages whose `node-gyp-build` or `bindings` was replaced by one that answers from the
   * binary (SIG-1258), by name.
   */
  readonly answered: readonly string[];
  /** The executable, as an absolute path. */
  readonly bin: string;
  /** The module a host mounts, as an absolute path, when one was asked for. */
  readonly extension?: string;
  /** Everything written, the executable included, largest first. */
  readonly chunks: readonly BuiltChunk[];
  /**
   * What was left as an import rather than inlined, in the order given -- and then the packages
   * `addonExternals` names, which a second pass over the same app has to be given as well.
   */
  readonly external: readonly string[];
  /**
   * The physical path of every module in the graph, for a caller that writes
   * somewhere other than `out` -- `sigil package`, whose binaries go where its
   * bundle does not, and which empties that directory only once this is known.
   */
  readonly modules: readonly string[];
  /**
   * Every package whose code went into the bundle, largest first.
   *
   * The zero-dependency promise is about what *sigil* adds, and this is the
   * other half of saying it honestly: an app that imports something is
   * bundling it, and a build that silently inlines two megabytes of somebody
   * else's library has told the author nothing. `@ttylabs/sigil` is in the
   * list like any other, because what the runtime costs is exactly as worth
   * knowing as what a dependency costs.
   *
   * The bytes are before minification; see `inlinedPackages()` for why that
   * is the only per-package figure there is.
   */
  readonly inlined: readonly InlinedPackage[];
  /**
   * Whether anything in the graph imported `@ttylabs/sigil/updates`.
   *
   * Asked so `sigil package` can refuse a binary whose update check would
   * silently never report anything -- a compiled app has no runtime to spawn
   * and no npm default, so one that imports the check and declares nothing
   * for it to look at is an app with a feature that does not work.
   *
   * It watches the **specifier** rather than a resolved path, because the
   * path is a different string in a monorepo, in an install and under a
   * link, while the specifier is what an app writes -- and a re-export
   * through a barrel still writes it somewhere in the graph.
   */
  readonly usesUpdateCheck: boolean;
  /**
   * Whether a module that imports `@ttylabs/sigil/updates` reaches `check()` itself
   * rather than only a builder (SIG-609).
   *
   * `usesUpdateCheck` is the specifier and cannot tell the two apart, and they are
   * different apps: one that only names a checker in its schema has an automatic
   * check, while one that calls `check()` has a call reading `sigil.json` and not
   * the schema. Read off the importing module's own imports and exports, so what
   * it cannot see -- a dynamic `import()` -- is `false`.
   */
  readonly importsCheck: boolean;
  // there is no `generated` here any more. It handed back the path of the
  // generated entry, nothing in either package ever read it, and the per-build
  // directory is removed before this result is returned -- so keeping it would
  // mean publishing a path that is guaranteed not to exist. That is the same
  // call `Command.file` got, for the same two reasons: unread, and wrong.
  /**
   * The packages `carryAddons` listed that no addon was reached from, which is a name that is
   * wrong, stale, or in `external` as well (SIG-1249). Sorted as given.
   */
  readonly unusedAddons: readonly string[];
  /**
   * What shaking the utility sheet came to, or `undefined` when nothing in the
   * app called `utilitySheet()` -- which is most apps, since it is opt-in.
   *
   * Reported for the reason `templates` is: "this app names twelve utilities"
   * and "the analysis found nothing and dropped 383 rules the app needed" look
   * identical from outside, and only one of them is what anybody wanted.
   *
   * It describes **the sheet this build produced for the calls it rewrote**,
   * which is a narrower claim than "this is what is in the bundle" and is worth
   * reading as the narrower one. Two things can part them, and neither is
   * detectable from here. A second call in a shape the matcher cannot claim --
   * `const { utilitySheet } = style` -- is left alone with the whole 383-rule
   * sheet behind it, so both sheets ship while the count names one; that is the
   * same silent miss the matcher documents everywhere else, seen from the
   * report's side. And a rewritten call that tree-shaking then drops takes its
   * sheet with it, so the count names one that is not there at all. Detecting
   * either means asking the written bundle whether a dropped rule survived in
   * it, which is a substring search that an app writing its own CSS can fool --
   * a false alarm about a correct build, which is the one thing this repository
   * will not print.
   */
  readonly styles?: ShakenStyles;
  /**
   * How many `ui` templates were compiled.
   *
   * Reported because it is the difference between "this app ships no template
   * parser" and "this app has no templates", and those look identical from the
   * outside. A build that silently compiled none when the author wrote twelve is
   * the failure mode worth being able to see.
   */
  readonly templates: number;
}

/**
 * Bundles an app.
 *
 * A package that reaches a native addon nothing carries is left as an import, which only the graph
 * can say: the first pass stops at the end of the build, before it renders or writes a byte, and
 * the second runs with those packages in `external` (SIG-1249). Nothing is written by the first,
 * so what a refused build leaves in the output directory is what it always left.
 *
 * What the built app's loader hook is to be given is the same kind of fact, asked the same way
 * (SIG-1261): which names the inlined packages declare and the bundle did not inline is read off the
 * graph, so a pass that finds some stops and the next one has the hook in it. An app whose inlined
 * packages declare nothing of the kind is bundled once, and has no hook.
 *
 * @param options - The app, the tree, and where the output goes.
 * @returns What it wrote.
 */
export async function bundleApp(options: BundleOptions): Promise<BundleResult> {
  let next = options;
  let externals: readonly AddonExternal[] | undefined;

  // at most three passes: one that learns what to leave out, one that learns what the app's loader
  // hook is to be told, and the one that writes. Each question is asked of one pass only
  for (;;) {
    try {
      const done = await bundleOnce(next);

      return externals === undefined ? done : { ...done, addonExternals: externals };
    } catch (error: unknown) {
      if (error instanceof ExternalizeAddons) {
        // leaving a package out that did not leave the addon out is a build the caller cannot be
        // told to repeat, so it is said as what it is and never as the retry's own signal
        if (externals !== undefined) {
          throw new CLIError(
            `Cannot build: leaving ${error.found.map((one) => escapeValue(one.package)).join(', ')} as an import did not leave out the native addon ${error.found.flatMap((one) => one.addons.map((file) => escapeValue(file))).join(', ')}, so there is no package to import it from. List the package that loads it in "build.addons" in sigil.json to carry it, or run "sigil package", which carries the addon inside the binary.`
          );
        }

        externals = error.found;
        next = {
          ...next,
          external: [...(next.external ?? []), ...error.found.map((one) => one.package)],
        };
      } else if (error instanceof InstallHook) {
        next = { ...next, hook: error.plan };
      } else {
        throw error;
      }
    }
  }
}

/** One pass of `bundleApp()`. */
async function bundleOnce(options: BundleOptions): Promise<BundleResult> {
  const restoreNames = nameRestorer(COMPONENT_NAMES);
  const {
    addonHook,
    addons: addonRuntime,
    app,
    beforeWrite,
    bin,
    binName,
    carryAddons = [],
    compileCache = false,
    crashes,
    defaultLocale,
    extension = false,
    external = [],
    form = 'esm',
    features,
    hook: settled,
    out,
    outputs = [],
    safelist,
    shake = true,
    shared = false,
    sourcemap = true,
    updateCheck,
  } = options;

  // what is left once the settled features are applied: every reader of the tree below, the
  // extension plan and the generated entry included, sees one tree, so a module behind a command
  // settled off is in none of them
  const tree: ResolvedTree = features
    ? { ...options.tree, commands: settleTree(options.tree.commands, features) }
    : options.tree;

  // CommonJS is one file by construction rather than by preference: a Node
  // single executable embeds one script and cannot `import()` at all -- every
  // spelling of it, relative, an absolute `file://` URL, and
  // `new Function('s', 'return import(s)')`, fails `ERR_UNKNOWN_BUILTIN_MODULE`
  // inside a SEA, because the injected loader resolves builtins and nothing
  // else. So there is nowhere for a chunk to be and `codeSplitting` is off.
  //
  // What that costs is the lazy *parse* and not the lazy *execution*: rolldown
  // inlines each `import()`ed module and leaves the `import()` itself, so a
  // command body still runs only when its command is matched. Measured, the
  // parse was worth nothing anyway -- see AGENTS.md.
  const cjs = form === 'cjs';

  // what a mountable build cannot be, said by the function that would otherwise
  // produce a bundle with no second entry. The command refuses these first with a
  // sentence about the manifest; this is for a caller that is not the command
  if (shared && !extension) {
    throw new CLIError('Cannot build the shared form of an extension without the extension.');
  }

  // the executable's name against the two files an extension build writes beside it
  const reserved = [EXTENSION_FILE, SHARED_EXTENSION_FILE].find(
    (file) => `${binName}.mjs`.toLowerCase() === file
  );

  if (extension && (bin !== undefined || cjs || reserved !== undefined)) {
    throw new CLIError(
      bin !== undefined
        ? 'Cannot build an extension from an executable of its own: it calls main() itself, so there is no schema for a host to mount.'
        : cjs
          ? 'Cannot build an extension as CommonJS: a mountable extension is an ES module, and extensions stay outside packaged binaries.'
          : `Cannot build an extension named "${escapeValue(binName)}": the executable would be written over the extension, whose files are always ${EXTENSION_FILE} and ${SHARED_EXTENSION_FILE}. Give the executable another name with --name.`
    );
  }

  // named once and read by both the write and the `chmod`, because the two
  // really did come apart: the write took the extension from `form` while the
  // `chmod` spelled `.mjs` on its own, so a CommonJS bundle was written
  // correctly and then failed with an `ENOENT` naming a file the build had
  // never been asked to produce
  const entryFile = `${binName}.${cjs ? 'cjs' : 'mjs'}`;

  // what the executable is a launcher of: the bundle takes another name and the executable is
  // written after the gates below, so a refused build leaves nothing of it behind (SIG-1347).
  // Not for an executable of the app's own (`--bin`): once the entry is imported by another
  // module, `import.meta.main` is false and `import.meta.url` is not `process.argv[1]`, so an
  // entry that guards on either would run nothing, silently
  const launched = compileCache && !cjs && !shared && bin === undefined;
  const bundleFile = launched ? appFile(binName) : entryFile;

  // imported here rather than at the top, the way the runtime defers its own
  // heavy modules: rolldown is a native binary, and `sigil check` has no use
  // for it
  const { rolldown } = await import('rolldown');

  // what `generateBundle` refused, kept to be thrown as itself: rolldown wraps
  // an error raised in a hook as `[plugin ...] RolldownError` with its own
  // stack, and what reaches the user is the message, never a stack
  let refused: string | undefined;
  // and the error itself where it was one, so that a file system error from
  // `clean()` reaches `escaped()` still carrying its `code` and `syscall`
  // (SIG-552): rebuilt from its message it would read as rolldown's
  let refusedWith: Error | undefined;
  let modules: readonly string[] = [];

  const generated = bin ? undefined : entryLocation(app, out, extension);
  const input = bin ?? generated!.file;
  // a single-file build has nowhere to put a chunk. The others keep the modules every run
  // loads together, so that a `--version` reads a few files and not two dozen (SIG-1380). Not
  // for a `bin` of the app's own, which may answer without calling `main()`, and not for an
  // app that writes an extension, since the two entries would share the chunk and a host that
  // imports the extension would load the whole parser with it
  const startup =
    !cjs && generated && !generated.extension ? startupChunk(RUNTIME, generated.file) : undefined;
  // every module rolldown is pointed at, named. One entry is a path; two are a
  // record, so that each is written under the name it is asked for
  const inputs: Record<string, string> | string = shared
    ? { [EXTENSION_ENTRY]: generated!.extension! }
    : generated?.extension
      ? { [EXTENSION_ENTRY]: generated.extension, bin: generated.file }
      : input;

  // the sigil extensions the schema and its commands declare with a literal path, which the
  // entry imports so that they are chunks of the app rather than a directory to find.
  // Planned before the bundle because a shared one changes how the bundle resolves
  const plan = generated ? planExtensions(app, tree.commands) : undefined;
  const scopes = [
    ...(plan?.bundled ?? []),
    ...(plan?.commands ?? []).flatMap((it) => it.sites.flatMap((site) => site.bundled)),
  ].flatMap((it) => (it.scope === undefined ? [] : [it.scope]));

  // what the bundle carries of native addons: nothing unless a binary is being made
  const embedding = addonRuntime
    ? addonPlugin({ hook: addonHook, input, runtime: addonRuntime })
    : undefined;
  // what a built app's loader hook is given: the addons of the packages that are listed, which the
  // manifests say, and what the inlined packages declare, which is for a pass that has seen the
  // graph to say (SIG-1261). The shared form of an extension imports its runtime from the host, which
  // may not have the helper, so it has none
  const carried =
    addonRuntime || shared || settled !== undefined || !carryAddons.length
      ? undefined
      : carriedAddons(app.root, carryAddons);
  const beside = addonRuntime
    ? undefined
    : addonsBesidePlugin({
        carry: carryAddons,
        discover:
          settled !== undefined || shared
            ? undefined
            : (ids) =>
                runtimeNeeds(
                  inlinedDirectories(app.root, ids.filter((id) => isAbsolute(id)).map(landsAt)),
                  external
                ),
        hook:
          shared || addonRuntime
            ? undefined
            : (settled ??
              (carried?.addons.length
                ? { addons: carried.addons, listed: carried.matched, needs: {}, via: {} }
                : undefined)),
        input,
        // an error is thrown as itself, so the pass that catches it can read what it holds
        refuse(error) {
          refused = error.message;
          refusedWith = error;
        },
        root: app.root,
      });
  const carrying = (embedding ?? beside)!;
  const unresolved: RolldownLog[] = [];
  // a template that cannot be compiled, collected rather than thrown out of the
  // hook: rolldown folds a hook's throw into an aggregated message with the
  // toolchain's own stack in it, and one throw stops at the first module where
  // an app with three broken modules should hear about all three
  const uncompiled: Diagnostic[] = [];
  let templates = 0;
  let usesUpdateCheck = false;
  let importsCheck = false;

  // what a build that settles a feature does to the code (SIG-1368): two transforms over the
  // app's own modules, which exist only for a build that settled something, and whose findings
  // are raised after the bundle with the template compile's
  const folding: FeaturePlugins | undefined = features?.size
    ? featurePlugins({
        own: ownedBy(app.root, plan),
        followed: findSchema(app.entry),
        schema: schemaModule(app.entry),
        settled: features,
      })
    : undefined;
  // an off feature leaves a name in nothing, and a source map that carries the source it maps
  // carries the name too: the maps still resolve against a checked-out tree without it
  const settledOff = features !== undefined && [...features.values()].includes(false);

  // worked out on the first module that turns out to call `utilitySheet()`,
  // and never for an app that does not: the scan walks the app's source tree
  // and the sheet regenerates 383 rules, neither of which an app that has not
  // opted into utilities should pay for
  const shaker: Shaker | undefined = shake
    ? createShaker(app.root, { exclude: [out, ...outputs], safelist })
    : undefined;

  const bundle = await rolldown({
    // rolldown warns when JavaScript callbacks -- plugin hooks and option
    // callbacks -- take most of a build, as `[PLUGIN_TIMINGS] JavaScript callbacks
    // ran for 3.4s of the 3.5s build (97%)`. Every callback in this build is the
    // toolchain's own (`sigil:templates`, `sigil:update-check` and the rest of
    // this list), so the warning is advice to a plugin author that nobody who
    // reads it can act on -- an app's build was told to optimize a plugin it did
    // not write -- and it is a fact about how busy the machine was, not about the
    // app: a slow Windows runner put it in the summary `output-forms.test.ts`
    // compares exactly (SIG-627). It is the check that is off rather than the
    // log that is dropped, so the build also stops measuring every hook for a
    // number nothing reads.
    checks: { bundlerTimings: false },
    // left as imports rather than inlined. Rolldown does not report these as
    // unresolved, which is the point: an external is a deliberate answer to
    // "this cannot be inlined" and an unresolved import is the absence of one
    // a conditional rather than a spread, which reads a string as its letters: `flatMap()` on
    // what is not an array throws, and a test holds that to be a build that leaves nothing
    external: (shared ? [...external, RUNTIME] : external).flatMap((name) => [
      name,
      new RegExp(`^${escapeRegExp(name)}/`),
    ]),
    input: inputs,
    // an import a bundler cannot resolve is left as an import, so the bundle
    // reaches for it at run time -- which is the zero-dependency promise
    // broken without anybody being told. It is collected and raised below
    // rather than warned about, because a build that cannot find the runtime
    // has not built anything worth running
    onLog(level, log, handler) {
      const message = String(log.message ?? '');

      if (log.code === 'UNRESOLVED_IMPORT') {
        unresolved.push(log);
        return;
      }

      // the one warning this build asks for and does not want reported.
      // Setting `transform.jsx.importSource` makes rolldown say that it beat
      // `compilerOptions.jsxImportSource`, and it says so without comparing
      // the two -- measured: an app whose tsconfig names `@ttylabs/sigil`,
      // which is what `sigil new` scaffolds, gets the warning for being
      // right. A warning that fires on correct code teaches people to ignore
      // warnings, which is the rule already written down for reading a file
      // off `import.meta.url`.
      //
      // It is every scaffolded TypeScript app rather than the few with a
      // `.tsx`: loading the tsconfig is what reports the conflict and a
      // `.ts` module loads it whether or not it holds JSX, measured, while a
      // `.js` module does not. And it is reported even where the tsconfig
      // did not win -- a per-file `@jsxImportSource` beats both and the
      // warning still names the tsconfig -- so some of what it says is not
      // true either.
      //
      // Scoped to the field rather than switched off with
      // `checks: { configurationFieldConflict: false }`, so a conflict about
      // any of the other options this build sets still reaches whoever is
      // building. Matching the message is what that costs, and it fails in
      // the safe direction: reworded, the warning comes back.
      if (log.code === 'CONFIGURATION_FIELD_CONFLICT' && message.includes('jsxImportSource')) {
        return;
      }

      // the start-up chunk holds the runtime's parser beside the modules it also
      // `import()`s, which rolldown reports as an `import()` that moves nothing (SIG-1380).
      // Only where every file named is the runtime's: an app's own is still said
      if (log.code === 'INEFFECTIVE_DYNAMIC_IMPORT' && startup?.isImportWarning(log)) {
        return;
      }

      // every other log is rolldown's to print, and rolldown prints the file
      // it is about and its message as they stand: a module at
      // `h<ESC>]0;T<BEL>d/helper.js` that calls `eval` wrote the retitle to
      // stderr on a build that went on to succeed, or to fail on something else
      // (SIG-447, found in review). So the two app-supplied halves of what
      // rolldown's printer reads are escaped before it reads them -- the file
      // with `escapeControls()`, the message with `diagnosticMessage()`'s rule --
      // and the rest of the log is handed over untouched. The message is its
      // first line only, for the reason `bundleError()` gives: the rest is the
      // boxed frame, which names the file again, and a newline in that name is
      // the one character the rule keeps -- measured, a directory called
      // `h<LF>WARN forged` printed a line of its own. The file is still named,
      // escaped, by the `loc` the printer leads with
      handler(level, {
        ...log,
        message: escapeMessage(firstLine(message)),
        ...(log.loc?.file !== undefined && {
          loc: { ...log.loc, file: escapeValue(log.loc.file) },
        }),
      });
    },
    platform: 'node',
    plugins: [
      carrying.plugin,
      ...(startup ? [startup.plugin] : []),
      ...(scopes.length && generated ? [sharedRuntime(scopes, generated.file)] : []),
      {
        name: 'sigil:update-check',
        /**
         * Records whether the update check is in this graph at all.
         *
         * A `resolveId` that answers `null` and only watches, which is the
         * cheapest honest way to ask: the question is about the module
         * graph, so it is asked of the thing that builds one.
         */
        resolveId(source: string, importer?: string) {
          if (source === UPDATE_CHECK_SPECIFIER) {
            usesUpdateCheck = true;
            // which name was imported is a question about the importing module,
            // and only worth asking until one of them has said yes (SIG-609)
            if (!importsCheck && importer !== undefined && importsCheckFunction(importer)) {
              importsCheck = true;
            }
          }
          return null;
        },
      },
      {
        name: 'sigil:templates',
        /**
         * Compiles a module's `ui` templates on the way in, so the parser,
         * the tag and the IR walk shake out of the bundle.
         *
         * A `transform` rather than a pass over the app's files beforehand,
         * because rolldown is what knows which modules are actually reached:
         * a template in a file nothing imports costs nothing here, and a
         * template inside a dependency is compiled the same way the app's own
         * are. The map is returned because a transform without one is
         * `SOURCEMAP_BROKEN` *and* silently drops the module from the map --
         * measured, not assumed.
         */
        transform: {
          /**
           * Narrowed before the handler is reached rather than inside it.
           *
           * rolldown applies these natively, so a module that cannot hold a
           * template never crosses into JavaScript at all -- and most modules
           * in a bundle are the runtime's own. Asking inside the handler
           * instead costs the per-module call itself rather than the parsing,
           * which a substring test already skipped; AGENTS.md carries the
           * measurement, and it is stated there rather than here as well
           * because two spellings of one number is how the two come to
           * disagree -- which they had, by 2ms of a noise band a few ms wide.
           *
           * `code` is the substring that has to be there for a template to
           * exist, since the tag is only the tag because something imported
           * it. `id` is the extensions `parseModule()` can read, so JSON, a
           * `.node` binding and whatever virtual module a plugin invented are
           * all out. The `id` pattern is matched against forward slashes
           * whatever the platform, which rolldown documents and which is why
           * it needs no Windows spelling.
           */
          filter: {
            code: new RegExp(escapeRegExp(TAG_MODULE)),
            id: MODULE_RE,
          },

          handler(code: string, id: string) {
            // no extension or substring test here: the filter above is what
            // does the narrowing, natively, and verified -- the `buildable`
            // fixture reaches this handler zero times and `templated` reaches
            // it exactly once, for the one module holding a template. A second
            // check would be a guard that reads as load-bearing and is not
            let compiled;
            try {
              compiled = compileTemplates(id, code);
            } catch (e: unknown) {
              if (!(e instanceof TemplateCompileError)) {
                throw e;
              }
              // the module is left as it was, which is still JavaScript, so
              // rolldown carries on and every other broken module is found
              // too; the build is refused after the write, below
              uncompiled.push(...templateDiagnostics(e));
              return null;
            }
            if (!compiled) {
              return null;
            }

            templates += compiled.count;
            return { code: compiled.code, map: compiled.map };
          },
        },
      } satisfies Plugin,
      {
        name: 'sigil:styles',
        /**
         * Rewrites a module's `utilitySheet()` calls to the shaken sheet, so
         * the 383 rules an app names a dozen of leave the bundle rather than
         * being replaced in it.
         *
         * A `transform` for the reason the template pass is one, and a
         * *second* plugin rather than a branch inside that one: the two ask
         * different questions about different imports, rolldown composes their
         * source maps for us, and each stays testable on its own. What it
         * costs is a module holding both a template and a sheet call being
         * parsed twice, which is one module in an app.
         */
        transform: {
          /**
           * `code` is the substring that has to be there for a call to exist,
           * since `utilitySheet` is only itself because something imported it.
           * `id` is the same extension set the template pass uses. Both are
           * applied natively, so a module that cannot hold a call never
           * crosses into JavaScript.
           *
           * The **module** rather than the export name, though
           * `utilitySheet` is distinctive enough to filter on and would be
           * tighter: every shape that can call it mentions it, so that
           * filter would be sound -- except for the one it is not, a name
           * written with a unicode escape, which oxc decodes and a substring
           * search does not. That is a new silent miss bought for a
           * measurement that says there is nothing to buy: the `styled`
           * fixture reaches this handler **once**, and the toolchain's own
           * build has four modules mentioning the specifier at all. Same
           * filter as the template pass, for the same reason, with the same
           * boundary.
           */
          filter: {
            code: new RegExp(escapeRegExp(STYLE_MODULE)),
            id: MODULE_RE,
          },

          handler(code: string, id: string) {
            if (!shaker) {
              return null;
            }

            const shaken = shakeStyles(id, code, () => shaker.sheet());
            if (!shaken) {
              return null;
            }

            // `shaken.sites` is not added up here, and the counter that did
            // was deleted: the sheet is asked for only once a call has been
            // found, so a shaker that has a result is one that rewrote at
            // least one site. Sabotage said so -- dropping the `&& sites`
            // from the report failed no test, because it could not
            return { code: shaken.code, map: shaken.map };
          },
        },
      } satisfies Plugin,
      ...(folding?.plugins ?? []),
      {
        name: 'sigil:component-names',
        /**
         * Writes a framework component's name back where the bundler took it
         * off (SIG-957), which is the half of `mangle.reserved` it cannot reach.
         * See `keep-names.ts`.
         */
        renderChunk(code: string, chunk: { fileName: string }) {
          return restoreNames(code, chunk.fileName) ?? null;
        },
      } satisfies Plugin,
      {
        name: 'sigil:own-source',
        /**
         * Refuses an output that would land on a module the bundle was built
         * from, before anything is written.
         *
         * The clean guard in `commands/_inspect.ts` can only refuse what is
         * known before the bundle, and under `--no-clean` at the app root the
         * rest is a write over a module only the graph knows: `src/index.mjs`
         * importing `../tool.mjs` in a package called `tool`, built
         * `--out . --no-clean`, replaced `tool.mjs` with the bundle and
         * reported success. `generateBundle` is the one moment the graph and
         * the file names both exist and nothing has been written yet. Each
         * side is asked by real path, because a write follows every link on
         * the way and a module id is whatever the resolver made of it.
         */
        generateBundle(outputOptions, outputBundle) {
          const real = new Set<string>();
          for (const id of this.getModuleIds()) {
            // a virtual module is not a file, and an id the file system cannot
            // resolve is compared as it is spelled rather than failing a build
            // over a question about where it would land
            if (isAbsolute(id)) {
              real.add(landsAt(id));
            }
          }
          modules = [...real];

          try {
            beforeWrite?.(modules);
          } catch (e: unknown) {
            refused = e instanceof Error ? e.message : String(e);
            refusedWith = e instanceof Error ? e : undefined;
          }
          if (refused !== undefined) {
            this.error(refused);
          }

          const dir = outputOptions.dir;
          if (!dir) {
            return;
          }

          // named relative to the root's real path, since that is what a module
          // id is under, and `/var` against `/private/var` reads as a climb
          const root = landsAt(app.root);

          for (const fileName of Object.keys(outputBundle)) {
            const path = resolve(dir, fileName);
            const landing = landsAt(path);
            if (real.has(landing)) {
              // both paths escaped where the sentence is built, because it is
              // thrown as itself and the file name is the app's (SIG-447)
              refused = `Refusing to write ${escapeValue(displayPath(path))}, which is ${escapeValue(displayPath(relative(root, landing) || landing))}, a module the app is built from. Name a directory that holds none of the app's source.`;
              this.error(refused);
            }
          }

          // last, once nothing else is going to refuse the write: what is left
          // is the file system's own answer, asked here by Node so that it is
          // Node's error that reaches `escaped()` and not rolldown's rewrite of
          // one (SIG-559). `refusedWith` is what carries it out of the hook
          try {
            // the launcher is written after the bundle and is not in it, so it is asked about
            // here too: a directory at its path is the same sentence as at any other file's
            prepareOutput(
              dir,
              launched ? [...Object.keys(outputBundle), entryFile] : Object.keys(outputBundle)
            );
          } catch (e: unknown) {
            refused = e instanceof Error ? e.message : String(e);
            refusedWith = e instanceof Error ? e : undefined;
          }
          if (refused !== undefined) {
            this.error(refused);
          }
        },
      } satisfies Plugin,
    ],
    resolve: { conditionNames: ['node', 'import', 'default'] },
    // JSX compiles against the runtime the app depends on, because rolldown's
    // own default is `react` and a framework that publishes `./jsx-runtime` has
    // no business shipping apps that import somebody else's. Left to the
    // default, a `.tsx` holding one JSX element built cleanly, reported
    // success, and died the first time the command was run with `Cannot find
    // package 'react'` -- a build that reported success and an executable that
    // dies the first time it is used, which is the shape `--external` is
    // written for one option along.
    //
    // rolldown *does* read the app's `tsconfig.json`, and that was the first
    // thing measured rather than assumed: `tsconfig` defaults to `true` and it
    // is resolved by walking up from each module, so an app whose config names
    // `jsxImportSource` already built correctly and the defect was only ever
    // the default. Which is why this is one option and not a `tsconfig`
    // reader: parsing one means JSONC and an `extends` chain, and a second
    // reader of the app's config is a second thing to disagree with the app's
    // own `tsc`.
    //
    // `importSource` alone, and the narrowness is the decision. Measured
    // against rolldown 1.2.11: this option beats a `jsxImportSource` from the
    // tsconfig, and everything else about the transform stays the app's --
    // `jsx: "react-jsxdev"` still reaches `@ttylabs/sigil/jsx-dev-runtime`,
    // `jsx: "react"` still emits `React.createElement`, and `jsx: "preserve"`
    // still preserves. Adding `runtime: 'automatic'` was tried and rejected:
    // it does fix `preserve` and classic, and it silently costs
    // `react-jsxdev` its dev runtime, which is a configuration this framework
    // publishes a runtime for -- re-measured when `preserve` was closed, since
    // this was the candidate for closing it, and the rejection holds. What the
    // option takes away in **this** build is the `panel.tsx` string and the
    // `fileName` property, not the `jsx-dev-runtime` chunk: minification is on,
    // so that chunk is inlined and gone either way, and the string is the marker
    // `test/fixtures/jsx-dev/` pins for exactly that reason. See `rawJsxIn()`
    // below for the whole table. What `preserve` leaves behind is a
    // bundle that keeps the JSX and dies with `Unexpected token '<'`, which is
    // **refused** rather than honoured -- by `rawJsxIn()` below, which asks
    // what was written rather than what the tsconfig said, so this stays one
    // option with no config reader of its own.
    //
    // What it costs is an app that names a different automatic import source
    // in its tsconfig, which this overrides. Deliberate: the JSX in a sigil
    // app has to produce sigil `Element`s for anything in the framework to
    // render it, and the one statement nothing here overrides is the per-file
    // `@jsxImportSource` pragma -- measured, it beats this option -- so the
    // escape hatch is the most explicit spelling there is rather than the
    // least. A tsconfig could not have been the whole answer in any case:
    // measured, `compilerOptions.jsxImportSource` does not reach a `.jsx` at
    // all, so a `.jsx` has never been configurable that way with a tsconfig
    // or without one.
    transform: {
      // the one value the runtime cannot read for itself and the schema has
      // nowhere to carry; absent, `check()` finds a free identifier and
      // behaves exactly as it does unbuilt
      // and the settled features, for the same reason: the runtime reads them where the app's
      // schema is not in its hand
      ...(updateCheck || features?.size
        ? {
            define: {
              ...(updateCheck && updateCheckDefine(updateCheck)),
              ...(features && featuresDefine(features)),
            },
          }
        : {}),
      jsx: { importSource: RUNTIME },
    },
  });

  // there is one leak and it is a write that rejects: `close()` used to be
  // the statement immediately after the write, so the unresolved gate,
  // `undo()`, `escapeChunks()` and the `chmod` below all ran with the bundle
  // already closed. A `finally` around the write alone would have closed the
  // same leak -- what the wide one buys is where the correctness lives. The
  // eager call was right only because nothing between the write and it threw,
  // which is a property of the fifty lines under it rather than of the call;
  // everything added since happened to be added *after* the close, and one
  // statement added before it would have brought the leak back with nothing to
  // notice. A `finally` over the whole use of the bundle is right by its shape,
  // and it closes exactly once on one path, so "was it closed" has one answer.
  //
  // It begins where the bundle exists, which is after `await rolldown()`
  // returns rather than at the call: a `rolldown()` that rejects hands back no
  // reference for anything here to close. Measured against rolldown 1.2.11 --
  // an `options` hook that throws rejects before a bundle is constructed, and a
  // missing input resolves to one -- so there is no reachable path where a
  // bundle exists and this function cannot see it.
  //
  // The generated entry is *written* here rather than before, so the directory
  // and the bundle are owned by the same block. Only the path has to exist
  // earlier, because it is `rolldown()`'s `input`; see `writeEntry()`.
  try {
    if (generated) {
      // the sigil extensions the schema declares with a literal path, which the entry
      // imports so that they are chunks of the app rather than a directory to find
      writeEntry(
        generated,
        app,
        tree,
        {
          commandExtensions: plan!.commands,
          crashes,
          defaultLocale,
          extensions: plan!.bundled,
        },
        cjs
      );
    }

    // generated by rolldown and written by Node, so that a write which fails
    // after `prepareOutput()` has looked is a Node error and not rolldown's
    // rewrite of one (SIG-573). `writeOutput()` has the reasoning
    const written = await bundle
      .generate({
        chunkFileNames: 'chunks/[name]-[hash].mjs',
        ...(cjs && { codeSplitting: false }),
        ...(startup && { codeSplitting: { groups: [startup.group] } }),
        dir: out,
        // one name for one entry, and the two names for two: the extension is
        // written as `EXTENSION_FILE` whatever the executable is called
        entryFileNames: shared
          ? SHARED_EXTENSION_FILE
          : generated?.extension
            ? (chunk: { name: string }) =>
                chunk.name === EXTENSION_ENTRY ? EXTENSION_FILE : bundleFile
            : bundleFile,
        format: cjs ? 'cjs' : 'esm',
        // the framework's components keep their names, so that an owner path on
        // a coded error says `<For>` and not what the minifier called it
        // (SIG-940). See `COMPONENT_NAMES` for what it costs and why not
        // `keepNames`; an app's own components are its own and are minified
        minify: { mangle: { reserved: [...COMPONENT_NAMES] } },
        // the first thing anybody debugging a built app wants, and nothing to
        // whoever never opens one -- but several times the size of the code it
        // describes, and a package publishing its `dist` publishes it too
        sourcemap,
        ...(settledOff && sourcemap && { sourcemapExcludeSources: true }),
      })
      .catch((e: unknown) => {
        // a refusal is thrown as itself, so the user reads the sentence and
        // not rolldown's wrapping of it with six frames of its own stack. What
        // rolldown found itself -- a module that does not parse, an export that
        // is not there -- is located in the app's source, so it is reported the
        // way a template that cannot be compiled is: see `bundleError()`
        throw refused === undefined ? bundleError(e) : (refusedWith ?? new CLIError(refused));
      });
    // the launcher is written last, after every gate below, so one a **refused** build left was
    // an earlier build's (`--no-clean`) -- and the refusal removes the bundle this build wrote
    // beside it, which leaves that launcher importing a file that is gone. So it goes first: a
    // build that does not finish leaves no executable at all, which is what a refusal already
    // meant when the executable was the bundle and the write overwrote it (SIG-1354)
    if (launched) {
      rmSync(join(out, entryFile), { force: true });
    }

    writeOutput(out, written.output);

    // a template that could not be compiled, asked first because it is about
    // the app's own source and the gates below are about what the bundle came
    // to -- and after the write for the reason the unresolved-import gate gives
    // below: the transform has not run until then. Sorted, since rolldown
    // transforms modules in whatever order it likes and a report that reorders
    // itself between two runs of one app cannot be diffed
    // and what the feature plugins would not rewrite, which is the same kind of finding: the app's
    // own source says something the build cannot settle, and a bundle built anyway would carry it
    const unsettled = [...uncompiled, ...(folding?.finish() ?? [])];
    if (unsettled.length) {
      undo(out, written.output);
      throw new DiagnosticError(unsettled.toSorted(byLocation));
    }

    // asked after the write, which reads backwards and is the only place the
    // answer exists. `rolldown()` builds nothing: rolldown's own documentation
    // says the module graph is not built until a method on the bundle is called,
    // so asking here before the write -- which is where this check used to sit --
    // asked an empty array and the gate had never once fired. Measured: an app
    // importing `totally-not-a-package` built and reported success, and so did
    // one whose JSX reached for `react`. It was untested, which is how a check
    // comes to be dead.
    //
    // It cannot be moved into a plugin hook either, and each candidate was tried:
    // `buildEnd` and `generateBundle` both run *before* the warning is reported,
    // so both see nothing. `generate()` first and `write()` after is the other
    // shape and is worse -- measured, the transform hook runs again for the
    // second call, which would double `templates` and compile every template
    // twice. So one bundling call, and what was written is unwound: exactly the
    // files rolldown reported, which is where the `.map`s are too. That call is
    // `generate()` and the write after it is Node's (`writeOutput()`, SIG-573),
    // which is not a second call into rolldown and runs no hook again.
    //
    // Reported as diagnostics rather than as rolldown's own messages, which
    // quote the module's path and the specifier exactly as they are and so
    // printed a file named `h<ESC>]0;T<BEL>d` as a sequence that retitles the
    // reader's window (SIG-447). Sorted for the reason `uncompiled` is.
    if (unresolved.length) {
      undo(out, written.output);
      throw new DiagnosticError(
        unresolved
          .map((log) =>
            logDiagnostic(
              log,
              `${unresolvedImport(log)}, and an unresolved import is one the built app would reach for at run time`,
              input
            )
          )
          .toSorted(byLocation)
      );
    }

    // the second thing a bundle can be wrong about in a way that only shows up
    // the first time somebody runs it, and the reason it is asked here rather
    // than configured away is one entry along in AGENTS.md
    const preserved = rawJsxIn(out, written.output);
    if (preserved) {
      undo(out, written.output);
      throw new CLIError(
        `Cannot build: ${escapeValue(preserved)} still holds JSX, so the built app would die with "Unexpected token '<'" the first time it was loaded.\n  Set "jsx" in the app's tsconfig.json to "react-jsx" or "react-jsxdev". "preserve" leaves JSX for a later tool to compile, and a bundle is the end of the pipeline -- there is no later tool.`
      );
    }

    // last, once nothing else is going to refuse the bundle, because it
    // rewrites the files the gates above read. A raw control character in a
    // tagged template or a regular expression is refused rather than escaped, since an escape changes
    // what the tag's `.raw` says -- SIG-394, and `escape-chunks.ts` for why
    let raw: ReturnType<typeof escapeChunks>;
    try {
      raw = escapeChunks(out, written.output);
    } catch (e) {
      // a pass that could not finish, by a map it could not read or a file it
      // could not write: the build fails, and what rolldown wrote still holds
      // the raw bytes the pass is for, so it is not left behind
      undo(out, written.output);
      throw e;
    }

    if (raw) {
      undo(out, written.output);
      const where = `${escapeValue(raw.chunk)}:${raw.line}:${raw.column}`;
      const code = `U+${raw.codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
      throw new CLIError(
        `Cannot build: ${where} holds a raw control character (${code}) inside ${raw.in}.\n  A build escapes every control character so a crash cannot write one to the reader's terminal, and an escape would change what the program reads -- \`strings.raw\`, \`RegExp.prototype.source\`, or the string a backslash before it makes. Write it as an escape (\`\\x1B\`, \`\\u009B\`) in the module that holds it, where the build leaves it as it is. The chunk's name says which module, unless it is shared.`
      );
    }

    const loads = chunkLoads(written.output);
    const launcher = launched ? generateLauncher(bundleFile) : undefined;
    const chunks = written.output
      .map((chunk) => ({
        loads: loads.get(chunk.fileName) ?? 'dynamic',
        name: chunk.fileName,
        size: Buffer.byteLength(
          chunk.type === 'chunk' ? chunk.code : (chunk.source as string | Uint8Array)
        ),
      }))
      .concat(
        // the executable is written below and is part of what was written
        launcher === undefined
          ? []
          : [{ loads: 'entry' as const, name: entryFile, size: Buffer.byteLength(launcher) }]
      )
      .sort((one, other) => other.size - one.size);

    const executable = join(out, shared ? SHARED_EXTENSION_FILE : entryFile);

    // the launcher takes the executable's name, which the bundle gave up for `bundleFile`
    if (launcher !== undefined) {
      writeFileSync(executable, launcher, 'utf-8');
    }

    // the bit, because a shebang without it is a file nobody can run. `0o755`
    // rather than a mask off the umask: what a bin needs is the same everywhere
    // and an umask that happened to be 077 would produce one only its owner
    // could execute. The shared form is a module and not run
    if (!shared) {
      chmodSync(executable, 0o755);
    }

    return {
      addonExternals: [],
      addons: carrying.addons(),
      answered: embedding?.served() ?? [],
      bin: executable,
      chunks,
      ...(generated?.extension && !shared && { extension: join(out, EXTENSION_FILE) }),
      external: [...external],
      inlined: inlinedPackages(
        app.root,
        shared
          ? generated!.extension!
          : generated?.extension
            ? [input, generated.extension]
            : input,
        written.output
      ),
      styles: styleReport(shaker),
      templates,
      modules,
      importsCheck,
      unusedAddons: beside?.unused() ?? [],
      usesUpdateCheck,
    };
  } finally {
    // this build's own directory, so removing it cannot disturb a build running
    // beside it -- which is the whole point of it being unique. Unconditional
    // rather than success-only: a refused build has no more use for a generated
    // entry than a finished one, and leaving one behind per failure is how
    // `node_modules/.sigil` fills up with the outputs of builds nobody kept
    if (generated) {
      try {
        rmSync(generated.dir, { force: true, recursive: true });
      } catch {
        // for the reason `close()` below is swallowed: a `finally` that throws
        // replaces the real diagnostic with one about a directory, and what is
        // left behind is a few kB inside `node_modules`
      }
    }

    try {
      await bundle.close();
    } catch {
      // `close()` never decides what the build answered, which is the same
      // rule `undo()` follows and for the same reason: a `finally` that
      // rethrows replaces the real diagnostic with one about releasing a
      // handle, and there is no error worse to report than the one that was
      // already on its way. It is swallowed on the success path too rather
      // than raised there, because the asymmetry would have to be stated as
      // "releasing the bundle is fatal only when everything else worked",
      // which reads backwards -- and what it would produce is a refused
      // build sitting beside a bundle that is complete, escaped and
      // executable, which is the shape `undo()` exists to prevent with
      // nothing left to unwind.
      //
      // Reachable, unlike the guards in `undo()`: measured against rolldown
      // 1.2.11, a plugin whose `closeBundle` hook throws throws out of
      // `close()`, as a `PLUGIN_ERROR`. This build's one plugin has only a
      // `transform`, so it cannot happen here today -- and a plugin is
      // exactly the kind of thing that gets added.
      //
      // Which is also why the eager call was *replaced* rather than joined to
      // this one. A second `close()` is **not** a no-op: measured, it resolves
      // and leaves `closed` true, and it runs every `closeBundle` hook again
      // -- a counting hook reached 3 after three closes, and a throwing one
      // threw from each. So two closes would run a plugin's teardown twice
      // for one build, which is a thing to get wrong rather than a tidiness
      // argument.
    }
  }
}

/**
 * Writes what rolldown generated, with Node, so that every failure of the write
 * is a Node error (SIG-573).
 *
 * `prepareOutput()` asks the file system the questions the write would, but it
 * can only ask what is true when it asks: a full disk, an I/O error, and a file
 * made or removed between the question and the write are answered by the write.
 * Left to rolldown's `write()` those arrive as its `UNHANDLEABLE_ERROR`, with
 * the path inside multi-line text of its own, and a newline in `--out` starts a
 * line nothing can tell from rolldown's. A Node error carries a `code` and a
 * `syscall`, which is what `escaped()` escapes whole -- so the write is Node's
 * and there is no rolldown error to recognise. The alternative, matching
 * rolldown's wording and escaping what follows, is a string the next rolldown
 * may reword.
 *
 * What `write()` did and this does is the same: make the file's directory, then
 * write the chunk's code or the asset's source as it stands, with the default
 * mode. The bytes are the ones `generate()` returned, so the `//#
 * sourceMappingURL` comment and each `.map` are as they were, and the passes
 * that read the output back afterwards read what is on disk, as before.
 *
 * A write that fails partway removes what this call wrote and reports the
 * original error (SIG-582). Every gate after the write unwinds the bundle with
 * `undo()`, and the write is the one step that left what it had made. What is
 * removed is each file this call **began** to write, the one that failed
 * included -- a write that runs out of disk leaves a truncated file, and one that
 * overwrote an earlier build's (`--no-clean`) has usually destroyed it already --
 * and is removed either way, as any later gate's `undo()` would remove it. A file not reached is
 * never in that list, so an earlier build's file under a name this one would have
 * written later survives: handing `undo()` the whole of `output` would delete it.
 * The cleanup is `undo()`'s, so it follows the rules recorded there and never
 * throws, and what is rethrown is the error Node raised, as it raised it.
 *
 * @param dir - The output directory.
 * @param output - What `generate()` produced.
 * @throws A file system error, as Node raised it.
 */
function writeOutput(dir: string, output: RolldownOutput['output']): void {
  const begun: { fileName: string }[] = [];
  try {
    for (const item of output) {
      const path = resolve(dir, item.fileName);
      mkdirSync(dirname(path), { recursive: true });
      begun.push(item);
      writeFileSync(path, item.type === 'chunk' ? item.code : item.source);
    }
  } catch (e) {
    undo(dir, begun);
    throw e;
  }
}

/**
 * Makes what the write is about to need, so a write the file system will refuse
 * is refused by Node and not by rolldown (SIG-559).
 *
 * A write rolldown fails itself arrives as its `UNHANDLEABLE_ERROR`, with the
 * path inside multi-line text of rolldown's own -- `Could not create directory
 * for output chunks: <out>` -- and `bundleError()` has to rebuild that as an
 * `Error` with neither a `code` nor a `syscall`. A newline in `--out` then
 * starts a line of the message that nothing can tell from rolldown's own, and
 * `f/x<LF>forged.ts:1:1: error: y/out`, under a file, printed `forged.ts:1:1:
 * error: y/out` at the start of a line a problem matcher reads as a diagnostic.
 * Parsing rolldown's sentence for the path was the other way and is refused: it
 * is a string the next rolldown may reword. This asks the file system the
 * questions the write would, with Node's own calls, so the failure is a Node
 * error carrying its `code` and `syscall`, which `escaped()` escapes whole.
 *
 * What it asks is each of the ways measured to fail a write: the output
 * directory, and the directory of each file -- `chunks` -- are made, which is
 * `ENOTDIR` for an `--out` under a file, `EEXIST` for one that is a file and
 * `EACCES` for one inside a directory that cannot be written; each of them
 * can be written to, which is a read-only `--out`; and no file is a directory,
 * which rolldown reports as `Failed to write file`. A link to nothing is asked
 * about the directory the whole chain of links ends in, since the write goes
 * through all of them (SIG-573). That last one
 * has no error of Node's to raise, so it is a sentence built here, with the path escaped
 * where it is built.
 *
 * Run from `generateBundle`, which is after `clean()` has emptied the
 * directory -- so what is asked is what the write will find -- and before the
 * write.
 *
 * Exported for the reason `undo()` is: the chain of links it follows cannot be
 * told from the write that comes after it by what a build prints, so a test
 * asks it directly (SIG-573).
 *
 * @param dir - The output directory.
 * @param fileNames - What the bundle is about to write, relative to it.
 * @throws A file system error, or a sentence naming a file that is a directory.
 */
export function prepareOutput(dir: string, fileNames: readonly string[]): void {
  mkdirSync(dir, { recursive: true });
  accessSync(dir, constants.W_OK);

  const asked = new Set<string>([dir]);
  for (const fileName of fileNames) {
    const path = resolve(dir, fileName);
    const parent = dirname(path);
    if (!asked.has(parent)) {
      asked.add(parent);
      mkdirSync(parent, { recursive: true });
      accessSync(parent, constants.W_OK);
    }

    const existing = statSync(path, { throwIfNoEntry: false });
    if (existing?.isDirectory()) {
      throw new CLIError(`Cannot write ${escapeValue(displayPath(path))}, which is a directory.`);
    }
    if (existing) {
      accessSync(path, constants.W_OK);
    } else if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      // a link to nothing: the write goes through it and makes what the chain
      // ends at, so what has to be there is the directory of that, however many
      // links it is away (SIG-573)
      accessSync(dirname(realPathOf(path)), constants.W_OK);
    }
  }
}

/**
 * What a bundle that rolldown refused throws: diagnostics where rolldown said
 * where, and its own sentence escaped where it did not (SIG-447).
 *
 * rolldown's message quotes the module it is about exactly as the file system
 * spells it, and the source line it frames exactly as the app wrote it -- so a
 * helper at `src/h<ESC>]0;PWN<BEL>d/helper.js` with a syntax error made a piped
 * `sigil build` retitle the reader's window, after the build had passed every
 * check of sigil's own. SIG-443 escaped every diagnostic where it is printed, and
 * this was not one: it was rethrown as rolldown wrote it.
 *
 * Each error rolldown located becomes a diagnostic, so it is printed by the one
 * writer every other finding goes through and escaped by `diagnosticLocation()`
 * and `diagnosticMessage()` -- which is the rule the ticket asked to be kept as
 * one. The location comes from `loc` and `id` rather than from rolldown's text,
 * and the message is built from the first line of rolldown's and its plain
 * `frame`, never from the boxed code frame in `message`: that frame names the
 * file again, and a newline in a file name is the one character the sink lets
 * through, so a frame carrying one could still forge a line a CI log reads as a
 * diagnostic. The first line can quote a file too -- `"x" is not exported by
 * "b.js"` -- and is cut at its first newline for the same reason, which loses the
 * rest of a name only when the name held a newline.
 *
 * An error rolldown did not locate -- an entry it could not resolve -- is not a
 * diagnostic, because pinning it on a file it is
 * not about would be a wrong answer said confidently. The whole message is thrown
 * instead, through `escapeMessage()`, which is `diagnosticMessage()`'s rule by
 * name. A write the file system refuses is not left to it: `prepareOutput()`
 * asks Node first, so what reaches here is not one (SIG-559).
 *
 * Exported for the reason `undo()` is: one shape it has to survive -- a plugin's
 * error carrying `loc: null` -- is not one this build's own plugins produce.
 *
 * @param error - What `generate()` rejected with.
 * @returns The error to throw.
 */
export function bundleError(error: unknown): Error {
  const errors: readonly RolldownLog[] =
    error !== null &&
    typeof error === 'object' &&
    Array.isArray((error as { errors?: unknown }).errors)
      ? (error as { errors: RolldownLog[] }).errors
      : [{ message: error instanceof Error ? error.message : String(error) }];

  if (errors.length && errors.every((log) => located(log) !== undefined)) {
    return new DiagnosticError(
      errors
        .map((log) => {
          const message =
            log.code === 'UNRESOLVED_IMPORT' && log.exporter !== undefined
              ? unresolvedImport(log)
              : firstLine(log.message);
          return logDiagnostic(log, `${message}${log.frame ? `\n${log.frame}` : ''}`, '');
        })
        .toSorted(byLocation)
    );
  }

  return new CLIError(
    escapeMessage(unstyled(error instanceof Error ? error.message : String(error)))
  );
}

/**
 * A rolldown log as a diagnostic, where rolldown said it was.
 *
 * `loc.column` is zero-based and a diagnostic's is one-based -- rolldown's own
 * frame prints `1:18` for a `loc.column` of 17 -- and `loc.file` is preferred over
 * `id` because it is the file the position is in.
 *
 * @param log - What rolldown reported.
 * @param message - What to say about it.
 * @param fallback - The file to name when rolldown named none.
 * @returns The diagnostic, always fatal.
 */
function logDiagnostic(log: RolldownLog, message: string, fallback: string): Diagnostic {
  return {
    column: log.loc ? log.loc.column + 1 : undefined,
    file: located(log) ?? fallback,
    line: log.loc ? log.loc.line : undefined,
    message,
    severity: 'error',
  };
}

/**
 * The file a rolldown log is about, or `undefined` when it names none.
 *
 * Asked of anything that is not a non-empty string rather than of `undefined`
 * alone, because a log is not only rolldown's: a JavaScript plugin's error is
 * handed back as the object it threw, and one carrying `loc: null` beside an
 * `id` read as located and then threw a `TypeError` over `null.column` -- an
 * error about the error, in place of it.
 *
 * @param log - What rolldown reported.
 * @returns The file.
 */
function located(log: RolldownLog): string | undefined {
  const file: unknown = log.loc?.file ?? log.id;
  return typeof file === 'string' && file !== '' ? file : undefined;
}

/**
 * What an import that could not be resolved is called: the specifier, quoted
 * and escaped by the producer, since a specifier is the app's string and an
 * escape sequence in it may be a newline (SIG-443's rule for what a producer
 * owes the sink).
 *
 * @param log - An `UNRESOLVED_IMPORT` log.
 * @returns The phrase.
 */
function unresolvedImport(log: RolldownLog): string {
  return `"${escapeValue(log.exporter ?? '')}" could not be resolved`;
}

/**
 * The first line of rolldown's message, without rolldown's colour.
 *
 * @param message - The message.
 * @returns Its first line.
 */
function firstLine(message: string): string {
  return unstyled(message).split('\n', 1)[0]!;
}

/**
 * Text without the SGR rolldown styles it with.
 *
 * rolldown colours its messages itself, from the environment -- `FORCE_COLOR`,
 * or a CI it recognises -- and escaping that colour would print
 * `\x1B[31m[PARSE_ERROR] \x1B[0m` to exactly the CI log the colour was meant
 * for. So SGR is taken off first, and only SGR: it is the one kind of sequence
 * that does nothing but style, and every other sequence, the retitle among them,
 * is left for the escape to show. An SGR inside a file name goes with rolldown's,
 * which costs that name a sequence the terminal would have hidden anyway.
 * `ansiMatcher()` and `isSgr()` say what a sequence and an SGR are, so this holds
 * no third reading of either.
 *
 * @param text - The text.
 * @returns The text with no SGR in it.
 */
function unstyled(text: string): string {
  return text.replaceAll(ansiMatcher(), (sequence) => (isSgr(sequence) ? '' : sequence));
}

/**
 * Which packages the bundle inlined, and how many bytes each contributed.
 *
 * The question SIG-73 left open and SIG-115 carried: an app that imports
 * something is bundling it, and the build has the module graph, so saying
 * nothing about it is a choice rather than a limitation. It is reported rather
 * than warned about, because inlining a dependency is what a bundle *is* --
 * what is worth knowing is the size, and the author is the one who can decide
 * whether it is too much.
 *
 * Which modules are a dependency's is `isAppsOwn()` read backwards, and it is
 * the part that took a review round. The owning package is then read from the
 * nearest `package.json` above the module, which is how node itself decides,
 * and cached per directory because a bundle is hundreds of modules over a
 * handful of packages.
 *
 * The bytes are `renderedLength`, which is what the module came to **after
 * tree shaking and before minification** -- measured, not assumed: the sum is
 * identical with `minify` on and off, and matches the unminified chunk size to
 * within a rounding of the chunk boundaries. So these do not add up to the
 * chunk sizes printed beside them, and they are not meant to: minification is
 * an output stage that runs after the modules are rendered, so there is no
 * per-module figure on the other side of it and apportioning one would be
 * inventing precision. What the number is good for is the question anybody
 * asks here -- is something enormous in this bundle, and what -- which needs
 * the magnitudes to be right rather than the total.
 *
 * Exported for its test, which hands it an output rather than building one:
 * two packages of exactly equal size are what the tie-break is for, and a real
 * bundle only produces them by coincidence.
 *
 * @param root - The app root, which everything under is the app's own.
 * @param entry - The module rolldown was pointed at, which is not a package; or
 *   every one of them, for a build with a second entry.
 * @param output - What rolldown wrote.
 * @returns One entry per package, largest first.
 */
export function inlinedPackages(
  root: string,
  entry: string | readonly string[],
  output: readonly { modules?: Record<string, { renderedLength?: number }>; type: string }[]
): InlinedPackage[] {
  const bytes = new Map<string, number>();
  const declared = new Map<string, readonly Runtime[]>();
  const owners = new Map<string, Owner | undefined>();
  // the root as the file system names it, because a module id is under its real path and an app
  // reached through a link -- `/var` on macOS, which is where the temporary directory is -- is
  // otherwise none of its own modules (SIG-1260)
  const app = landsAt(root);
  const inputs = new Set([entry].flat().map((file) => landsAt(file)));

  for (const chunk of output) {
    if (chunk.type !== 'chunk') {
      continue;
    }

    for (const [id, rendered] of Object.entries(chunk.modules ?? {})) {
      // a virtual module has no path to own it
      if (!isAbsolute(id)) {
        continue;
      }

      // resolved before it is compared, because a module id is not
      // necessarily spelled the way `resolve()` spells one: rolldown hands
      // back forward slashes on Windows, where `resolve()` produces
      // backslashes -- so a raw `startsWith()` there matches nothing and
      // every one of the app's own modules is reported as a package, which
      // the app's own `package.json` then happily names. The comparison has
      // to be between two spellings made the same way, which is the rule
      // `scanClassEvidence()` keeps for its exclusions
      const file = landsAt(id);

      // the entry is the build's own, and the generated one is the reason
      // this is asked at all: it is written inside `node_modules/.sigil`, so
      // `isAppsOwn()` correctly says it is not the app's -- and walking up
      // from it for an owner then finds the app's own manifest and reports
      // the app as a package it depends on. A `--bin` needs no such
      // exception, since it sits in the app tree like any other module
      if (inputs.has(file) || isAppsOwn(file, app)) {
        continue;
      }

      const owner = packageOf(dirname(file), owners);
      if (owner !== undefined) {
        bytes.set(owner.name, (bytes.get(owner.name) ?? 0) + (rendered.renderedLength ?? 0));
        if (owner.externalOn.length) {
          declared.set(owner.name, owner.externalOn);
        }
      }
    }
  }

  return (
    [...bytes]
      .map(([name, size]): InlinedPackage => {
        const externalOn = declared.get(name);
        return externalOn ? { bytes: size, externalOn, name } : { bytes: size, name };
      })
      // the tie-break is by code unit rather than by `localeCompare`, which
      // reads the process locale: one bundle reports in one order everywhere
      .sort((one, other) => other.bytes - one.bytes || byCodeUnit(one.name, other.name))
  );
}

/**
 * The directory of every package the bundle took code from, which is the set `inlinedPackages()`
 * counts and is asked for a different thing: where each one is, not what it came to (SIG-1246).
 *
 * @param root - The app's root.
 * @param modules - The physical path of every module in the graph, as `BundleResult.modules`.
 * @returns The directories, sorted.
 */
export function inlinedDirectories(root: string, modules: readonly string[]): string[] {
  const owners = new Map<string, Owner | undefined>();
  // the real path, which is what `modules` holds: asked of the root as it was spelled, an app
  // reached through a link is none of its own modules and its own manifest is a package (SIG-1260)
  const app = landsAt(root);
  const directories = new Set<string>();

  for (const id of modules) {
    // already physical, so only resolved: `modules` is asked of the file system where it is made
    const file = resolve(id);

    if (isAppsOwn(file, app)) {
      continue;
    }

    // the generated entry sits under `node_modules/.sigil`, so it is not the app's own and the
    // manifest above it is -- the app, which is not a package it inlined
    const owner = packageOf(dirname(file), owners);
    if (owner !== undefined && resolve(owner.directory) !== app) {
      directories.add(owner.directory);
    }
  }

  return [...directories].sort(byCodeUnit);
}

/**
 * Whether a module is the app's own code rather than something it depends on.
 *
 * Inside the app root **and** under no `node_modules`. Both halves are
 * load-bearing and each one alone is wrong in exactly the case the other
 * covers, which is what a review round found. An *installed* dependency lives
 * at `<app>/node_modules/left-pad`, which is inside the root -- so "outside the
 * root" alone reports a normally installed app as having inlined nothing at
 * all. A *linked* one resolves to a real directory with no `node_modules`
 * anywhere in its path -- so "contains `node_modules`" alone reports a bundle
 * that inlined the whole runtime as having inlined nothing, which is every app
 * in this repository and exactly what a test written here would have been blind
 * to.
 *
 * The `node_modules` segment is looked for **below the root** rather than in
 * the whole path, because an app may perfectly well live inside one -- a
 * package being built where it was installed -- and every module of it would
 * otherwise be filed under its own name.
 *
 * Exported for the reason `undo()` and `MODULE_RE` are: it is a claim about
 * paths, so it is worth asserting directly rather than through a bundler and a
 * real `node_modules` tree.
 *
 * @param file - The module, as the file system names it (`landsAt()`).
 * @param app - The app root, as the file system names it.
 * @returns Whether it is the app's own.
 */
export function isAppsOwn(file: string, app: string): boolean {
  if (file !== app && !isInside(app, file)) {
    return false;
  }
  return !file.slice(app.length).split(sep).includes('node_modules');
}

/**
 * What a manifest's `"sigil": { "external" }` names: the runtimes it knows, in
 * the order given, with anything else left out.
 *
 * A dependency's manifest is not the app's to fix, so a value this cannot read
 * is read as saying nothing rather than failing the build over somebody else's
 * package. A string where an array was meant is read as the one runtime.
 *
 * @param manifest - The parsed `package.json`.
 * @returns The runtimes, possibly none.
 */
function externalOn(manifest: unknown): Runtime[] {
  const sigil = (manifest as { sigil?: unknown }).sigil;
  const value =
    typeof sigil === 'object' && sigil !== null ? (sigil as { external?: unknown }).external : [];
  const listed = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  return [
    ...new Set(
      listed.filter((one): one is Runtime => (RUNTIMES as readonly unknown[]).includes(one))
    ),
  ];
}

/**
 * What the nearest `package.json` above a directory calls itself, and the
 * runtimes it says it cannot be inlined under.
 *
 * Cached per directory, and the cache holds the misses too -- a module outside
 * any package at all is a real answer, and re-walking to the filesystem root
 * for each of its siblings is the same walk over and over.
 *
 * @param from - The directory to start at.
 * @param cache - Directory to package, filled as it goes.
 * @returns The package, or `undefined` when nothing above names one.
 */
function packageOf(from: string, cache: Map<string, Owner | undefined>): Owner | undefined {
  const seen: string[] = [];
  let at = from;

  for (;;) {
    if (cache.has(at)) {
      const found = cache.get(at);
      for (const dir of seen) {
        cache.set(dir, found);
      }
      return found;
    }

    seen.push(at);

    let owner: Owner | undefined;
    try {
      const manifest: unknown = JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8'));
      const declared = (manifest as { name?: unknown }).name;
      // a manifest with no name is a real thing -- a private folder marking
      // its module type -- and it does not name a package, so the walk goes
      // on rather than stopping at it
      owner =
        typeof declared === 'string' && declared
          ? { directory: at, externalOn: externalOn(manifest), name: declared }
          : undefined;
    } catch {
      owner = undefined;
    }

    if (owner !== undefined) {
      for (const dir of seen) {
        cache.set(dir, owner);
      }
      return owner;
    }

    const up = dirname(at);
    if (up === at) {
      for (const dir of seen) {
        cache.set(dir, undefined);
      }
      return undefined;
    }
    at = up;
  }
}

/**
 * What the build says about shaking, or nothing when it did not shake.
 *
 * `undefined` when no module called `utilitySheet()`, which is a different
 * statement from "everything was kept" and has to read as one: an app that
 * never opted into utilities has no utility sheet in its bundle, and a line
 * saying `383 utility rules kept` about it would describe a sheet that is not
 * there.
 *
 * A shaker that *has* a result is one that rewrote at least one call, because
 * the sheet is asked for only after a call has been found -- so there is
 * nothing else to ask. A `sites` counter beside this said the same thing twice
 * and was deleted, for the reason sabotage deletes anything here: dropping it
 * failed no test, and it could not.
 *
 * @param shaker - The shaker, or `undefined` when shaking is off.
 * @returns The report, or `undefined`.
 */
function styleReport(shaker: Shaker | undefined): ShakenStyles | undefined {
  const sheet: ShakenSheet | undefined = shaker?.result();
  return sheet
    ? {
        kept: sheet.kept,
        total: sheet.total,
        unparsed: shaker?.unparsed() ?? [],
        variants: sheet.variants,
      }
    : undefined;
}

/** The part of a written chunk `chunkLoads()` reads. */
interface LinkedChunk {
  readonly fileName: string;
  readonly imports?: readonly string[];
  readonly isEntry?: boolean;
  readonly type: string;
}

/**
 * When each written file is loaded, read off the graph rolldown reports.
 *
 * Every chunk that is not the entry used to be called `lazy`, which was false
 * for the ones the entry imports **statically**: on a scaffolded app the entry
 * was 0.8 kB and the chunks it imports came to another 12 kB, all of it paid on
 * every `--help` and all of it labelled as though a command had to ask for it
 * (SIG-353). So the static closure of the entry is walked through each chunk's
 * `imports` -- rolldown's list of the chunks it imports statically, by file name
 * -- and what it reaches is `startup`. Everything else can only be reached
 * through a `dynamicImports` edge somewhere, and is `dynamic`: a command's own
 * module, or one of the runtime's, which `main()` may import on every run --
 * see `ChunkLoads` for why that is not narrowed further.
 *
 * Walked rather than read off `isDynamicEntry`, because that flag answers a
 * different question: a chunk can be the target of an `import()` and also be
 * imported statically by the entry, and it then loads at startup whatever the
 * `import()` says.
 *
 * Exported for the reason `rawJsxIn()` is: what it answers is worth asserting
 * directly as well as through a bundler.
 *
 * @param output - What rolldown wrote.
 * @returns Each file's name, mapped to when it loads.
 */
export function chunkLoads(output: readonly LinkedChunk[]): Map<string, ChunkLoads> {
  const byName = new Map(output.map((chunk) => [chunk.fileName, chunk]));
  const loads = new Map<string, ChunkLoads>(output.map((chunk) => [chunk.fileName, 'dynamic']));
  const pending = output.filter((chunk) => chunk.type === 'chunk' && chunk.isEntry);

  for (const entry of pending) {
    loads.set(entry.fileName, 'entry');
  }

  // a work list rather than recursion, and a chunk is queued only the first time
  // it is marked, so a cycle between two chunks -- which rolldown does emit --
  // ends rather than looping
  for (let chunk = pending.pop(); chunk; chunk = pending.pop()) {
    for (const name of chunk.imports ?? []) {
      const imported = byName.get(name);
      if (imported && loads.get(name) === 'dynamic') {
        loads.set(name, 'startup');
        pending.push(imported);
      }
    }
  }

  return loads;
}

/**
 * The first written chunk that is JSX rather than JavaScript, if there is one.
 *
 * ## What this is for
 *
 * An app whose `tsconfig.json` says `"jsx": "preserve"` asks for no transform at
 * all, and rolldown obeys -- so the bundle keeps its JSX, the build reports
 * success, and running it dies with `Unexpected token '<'`. That is the shape
 * `--external` and the unresolved-import gate are both written for, arriving
 * through a third door.
 *
 * ## Why detecting rather than configuring
 *
 * Overriding the mode means `transform.jsx.runtime`, which was measured and
 * rejected once already and re-measured here: adding `runtime: 'automatic'` does
 * fix `preserve`, and it silently costs `jsx: "react-jsxdev"` its **dev**
 * runtime, which is a configuration this framework publishes a runtime for.
 * Which marker says so depends on whether the output is minified, and the
 * distinction is worth keeping because only one of the two is what `sigil build`
 * writes. Unminified, the `jsx-dev-runtime` region goes and `_jsxFileName` with
 * it; **minified**, which is the default here, both are already gone and what
 * the option removes is the `panel.tsx` string and the `fileName` property --
 * exactly the marker `test/fixtures/jsx-dev/` was built to pin, since a string
 * survives minification where an identifier does not. The option also makes
 * rolldown report a **second** `CONFIGURATION_FIELD_CONFLICT`, about
 * `compilerOptions.jsx`, which the suppression above does not match because it
 * is scoped to `jsxImportSource` -- so that path would have printed a warning on
 * every build of exactly the app it was meant to fix.
 *
 * Detecting costs no tsconfig reader, contradicts nothing the app's own `tsc`
 * says, and answers for whatever else ever produces the same end state.
 *
 * ## Two questions, each meaningful on its own
 *
 * Asked by **parsing**, not by looking for `<`. A regex over minified output is
 * the trap this ticket warned about and it fired twice while this was being
 * written: the runtime's own error strings carry `<box>`, `<text>` and `<raw>`,
 * and `panel.tsx`'s doc comment carries the word `jsxDEV`, so two different
 * substring probes reported JSX in bundles that had none.
 *
 * What decides the refusal is one thing: **is there a JSX element in the chunk**,
 * asked by parsing the source with `lang: 'jsx'` and walking the tree for a
 * `JSXElement` or a `JSXFragment`. Nothing is inferred from a verdict.
 *
 * The parse that comes first -- does the chunk parse as it stands -- is a **cost**
 * filter and is worth reading as one, because it looks like half the answer and is
 * not. It cannot change what this reports, and the reason is a proof rather than a
 * measurement: JSX is a syntax error in JavaScript, so a chunk that parses under
 * its own name cannot contain a JSX node, and the walk would find nothing. What it
 * buys is that the **AST is never deserialized on a build that is fine**, which is
 * the expensive half -- measured, asking only about the errors over 9 chunks is
 * 2.0ms and touching `.program` as well is 9.9ms. Deleting it changes no answer
 * and no test, which is exactly what a filter should do.
 *
 * The first version of this inferred the second clause from a **parse
 * differential** -- fails under its own name, parses when offered as `.jsx` --
 * and that was wrong, because the extension moves two axes rather than one: oxc
 * reads the *source type* off it too. A `.mjs` is always a module while a `.jsx`
 * with no `import` or `export` in it is inferred a **script**, and a script is
 * allowed things a module is not. So every module-only error read as "JSX must be
 * why". Found by review, with an Annex B HTML comment; hunting the class it
 * belongs to turned up four more shapes -- a `-->` line, and `await` used as a
 * variable, a class name or a label -- and nobody had enumerated the set, which is
 * the actual argument against inferring rather than asking.
 *
 * Pinning the source type on both parses was the other candidate fix, and it is
 * the one to know about because it looks strictly safer and is not: see `AS_JSX`,
 * where it costs 50 of 180 measured combinations their JSX.
 *
 * A chunk that parses as neither is deliberately **left alone**: that is not this
 * failure, and refusing it would risk failing a build that works, since
 * `oxc-parser` and the oxc inside rolldown are separately versioned and a
 * grammar this one is behind on would read as a broken bundle. The structural
 * reason that is safe is stronger than any corpus: a chunk is oxc's own
 * parse-and-print output, so anything rolldown could emit, rolldown has already
 * parsed.
 *
 * Measured: `preserve` on a `.tsx` is the **only** tsconfig `jsx` value that
 * leaves raw JSX behind -- `react-native`, which `tsc` also treats as
 * preserving, is compiled by rolldown -- and `compilerOptions.jsx` does not
 * reach a `.jsx` at all, exactly as `jsxImportSource` does not. What it does not
 * catch is `jsx: "react"`, which emits `React.createElement` and parses
 * perfectly: that is a bundle that will not *run* rather than one that will not
 * *parse*, it is what AGENTS.md already records as the app's own choice, and an
 * app that really does depend on React can make it work.
 *
 * ## Read from disk, not from `written.output`
 *
 * `chunk.code` is byte-identical to the file today -- measured -- and reading it
 * would cost nothing. The file is read anyway, because the whole reason
 * `escapeChunks()` exists is that rolldown's in-memory view of a chunk and the
 * bytes it finally writes came apart once, and a check about whether **node** can
 * parse the bundle has to ask the bytes node will read. The cost is measured and
 * small: 2.7ms to read and parse a 9-chunk, 111 kB bundle and 4.8ms for 44
 * chunks of 182 kB. End to end, a `sigil build` of the fixture goes from 118ms
 * to 121ms with it, medians of nine interleaved -- 3ms either way, and a review
 * on another machine measured the same 3ms against a 73ms build, so the delta is
 * the number worth writing down rather than the absolutes.
 *
 * Exported for the reason `undo()` and `MODULE_RE` are: what it admits is worth
 * asserting directly rather than only through a bundler, and the
 * parses-as-neither case cannot be reached through one at all.
 *
 * @param out - The output directory.
 * @param output - What rolldown wrote.
 * @returns The first offending chunk's name, or `undefined`.
 */
export function rawJsxIn(
  out: string,
  output: readonly { fileName: string; type: string }[]
): string | undefined {
  for (const chunk of output) {
    // an asset is not a module, which is the same line `escapeChunks()`
    // draws -- and here it is a **cost** guard rather than a correctness one,
    // which is worth saying because it looks like the latter. A sourcemap
    // fails both parses and would fall into the conservative branch below
    // anyway, measured, so removing this changes no answer for anything
    // rolldown emits; what it changes is that the maps are read, and they are
    // the largest files in the output -- 288 kB of maps against 111 kB of
    // chunks on the fixture, which takes the pass from 2.33ms to 3.14ms. An
    // asset that is JSX, which an app shipping a template as one would be, is
    // the case where it changes an answer too, and that answer is that an
    // asset nobody imports is not a module that has to parse
    if (chunk.type !== 'chunk') {
      continue;
    }

    const file = join(out, chunk.fileName);
    const code = readFileSync(file, 'utf-8');

    // the cost filter, not half the answer: a chunk that parses cannot hold a
    // JSX node, so this only keeps the AST off the success path
    if (parses(file, code)) {
      continue;
    }
    // the whole of the answer, asked of the tree rather than of a verdict
    if (hasJsx(file, code)) {
      return chunk.fileName;
    }
  }

  return undefined;
}

/**
 * JSX admitted, and **nothing else pinned** -- the source type above all.
 *
 * Pinning `sourceType: 'module'` here is the obvious tidy-up and it is a
 * false-negative machine: measured over 180 combinations of a name, a body and a
 * JSX element, it loses the JSX in **50** of them. Every one is a chunk that
 * holds real JSX *and* something a module may not do -- `await` as an identifier,
 * a label or a class name, an Annex B HTML comment -- where the pinned parse
 * fails before the walk can see anything. The only job of this parse is to hand
 * the walk a tree, so the permissive reading is the right one; what the source
 * type does or does not allow is the *first* clause's business, and it is asked
 * there.
 *
 * The same measurement says pinning the first parse changes no answer in any of
 * the 180, because a JSX node is the whole of what this reports and a source
 * type cannot conjure one. So neither parse pins it, and there is one mechanism
 * rather than two that mask each other.
 */
const AS_JSX = { lang: 'jsx' } as const;

/**
 * Whether a source holds a JSX element.
 *
 * Parsed with JSX admitted and walked for the node, rather than inferred from the
 * parse succeeding: "it parses as JSX" is true of every ordinary JavaScript file
 * there is, so it proves nothing on its own, and the differential that made it
 * look like proof is the defect recorded above.
 *
 * `walk()` is the repo's own, driven by oxc's `visitorKeys`, so there is no
 * second copy of the grammar here and a JSX element nested somewhere this file
 * has never heard of is still found. It stops at the first one, since the
 * question is whether there is any.
 *
 * @param file - Where it came from, for the language default the options override.
 * @param source - The source.
 * @returns Whether a `JSXElement` or `JSXFragment` is in it.
 */
function hasJsx(file: string, source: string): boolean {
  const program = parseTree(file, source, AS_JSX);
  if (!program) {
    return false;
  }

  let found = false;
  walk(program, (node) => {
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      found = true;
    }

    return !found;
  });

  return found;
}

/**
 * Removes what a build wrote, because a refused build must leave nothing.
 *
 * The gate above can only be asked after the write, so by the time the answer
 * exists the bundle is on disk -- and a bundle that would die the first time it
 * was run is precisely what the refusal is about, so leaving it there would
 * answer the question and then hand over the thing anyway.
 *
 * Exactly the files rolldown reported, rather than the output directory: an
 * `--out` the build was told not to clean may hold somebody else's files, and
 * removing a directory this function does not own is how a mistyped path becomes
 * data loss. The assets are in that list too, which is where the sourcemaps are.
 *
 * Every path is checked to be **inside `out` before it is unlinked**, and that
 * guard was missing for a commit: `join()` normalises, so a reported name of
 * `../precious.txt` resolved to a file beside the output directory and was
 * deleted, while the separator check written next to it only ever protected the
 * directory climb. Not reachable through rolldown 1.2.11, which refuses such a
 * name before anything is written -- `entryFileNames` outside the directory is
 * `INVALID_OPTION` and a chunk name that climbs out is
 * `FILE_NAME_OUTSIDE_OUTPUT_DIRECTORY` -- and closed anyway, because the one
 * operation here is a delete and a delete is not the place to rely on somebody
 * else's validation. `escapeChunks()` builds the same paths and only writes to
 * them, which is why it is left as it is.
 *
 * Checked rather than resolved through `realpath`: if `out/chunks` is a symlink
 * then rolldown wrote through it, so what is being removed is still exactly what
 * this build put there, and resolving would refuse to clean up after a directory
 * layout somebody chose on purpose.
 *
 * A directory each of those files sat in goes with it, up to but never including
 * `out`, and only while it is empty -- `chunks/` is one this build made and an
 * empty directory left behind reads as a build that half happened. Emptiness is
 * what bounds it to directories nobody else is using, so a `--no-clean` output
 * holding somebody's own `chunks/index.html` keeps its directory.
 *
 * Exported for the reason `MODULE_RE` is: rolldown will not produce a name that
 * reaches the guard, so the only way to assert the guard is to call this.
 *
 * @param out - The output directory.
 * @param output - What rolldown wrote.
 */
export function undo(out: string, output: readonly { fileName: string }[]): void {
  const root = resolve(out);

  for (const chunk of output) {
    const file = resolve(join(out, chunk.fileName));
    // `isInside()` compares whole path segments, so that an `--out` of `dist`
    // cannot have `dist-old` read as being inside it
    if (!isInside(root, file)) {
      continue;
    }

    try {
      rmSync(file, { force: true });
    } catch {
      // what must survive this function is the error the build was about to
      // report, and a removal that throws replaces it with something about the
      // file system. `force` covers a file that is not there and not a
      // `fileName` that names a **directory**, which is `ERR_FS_EISDIR` --
      // rolldown 1.2.11 reports no such name, so this is the same kind of guard
      // as the containment check above: unreachable through the bundler, and
      // cheap where the alternative is a message about the file system in place
      // of the real one. Whatever could not be removed is skipped and the rest
      // of the list still is
      continue;
    }

    for (let dir = dirname(file); isInside(root, dir);) {
      try {
        rmdirSync(dir);
      } catch {
        // not empty, or already gone: either way there is nothing above it
        // left to remove
        break;
      }
      dir = dirname(dir);
    }
  }
}

/**
 * Which modules the feature plugins read: the app's own, and not a sigil extension it bundles.
 *
 * What an extension declares is its own, however it sits in the tree -- its schema has features the
 * host's does not, and a settled name that spells one the same is not about it (SIG-1366) -- so the
 * module a bundled extension is, and the directory of a shared one, are left alone.
 *
 * @param root - The app root.
 * @param plan - What the build bundles, which names the extensions.
 * @returns Whether a module is one to read.
 */
function ownedBy(root: string, plan: ExtensionPlan | undefined): (id: string) => boolean {
  const app = landsAt(root);
  const bundled = [
    ...(plan?.bundled ?? []),
    ...(plan?.commands ?? []).flatMap((it) => it.sites.flatMap((site) => site.bundled)),
  ];
  const modules = new Set(bundled.map((it) => landsAt(it.module)));
  const scopes = bundled.flatMap((it) => (it.scope === undefined ? [] : [landsAt(it.scope)]));

  return (id) => {
    // a virtual module is not a file
    if (!isAbsolute(id)) {
      return false;
    }

    const real = landsAt(id);
    return isAppsOwn(real, app) && !modules.has(real) && !scopes.some((dir) => isInside(dir, real));
  };
}

/** `@ttylabs/sigil` and every subpath of it, which is what an extension's shared form imports. */
const RUNTIME_IMPORT = new RegExp(`^${escapeRegExp(RUNTIME)}(?:/|$)`);

/**
 * Resolves the runtime a shared extension imports to the app's own copy (SIG-1013).
 *
 * An extension's shared form leaves `@ttylabs/sigil` as an import, and left to the
 * bundler it would be found from the extension's own directory -- an installed copy of
 * the package beside it, or none. Asked from the generated entry instead, it is the copy
 * the app itself inlines, so the app holds one runtime where the self-contained form
 * would have made two.
 *
 * **Scoped to modules under the extension's directory**, which is what it is asked about
 * and all it should answer: the app's own modules resolve as they always did, and an
 * extension that did not qualify for sharing is not in `scopes` and keeps its own copy.
 * The directory is asked both as it was written and as the file system resolves it,
 * because the bundler names a module by its real path and an extension linked from
 * somewhere else is under a symbolic link -- and the importer is asked both ways as well,
 * since the bundler's spelling of that real path is not always the file system's.
 *
 * @param scopes - The extensions' package directories.
 * @param from - A module of the app's own, which the specifier is resolved from.
 * @returns The plugin.
 */
function sharedRuntime(scopes: readonly string[], from: string): Plugin {
  const roots = scopes.flatMap((dir) => {
    const real = landsAt(dir);
    return real === dir ? [dir] : [dir, real];
  });

  // the importer as the file system names it, asked once per module: the bundler may spell
  // a module's path as a link stored it (on Windows a junction keeps the target's 8.3
  // short name, `RUNNER~1`), which is not the spelling `landsAt()` gives the directory
  const landed = new Map<string, string>();
  const within = (importer: string): boolean => {
    if (roots.some((root) => isInside(root, importer))) {
      return true;
    }
    let real = landed.get(importer);
    if (real === undefined) {
      real = landsAt(importer);
      landed.set(importer, real);
    }
    return roots.some((root) => isInside(root, real));
  };

  return {
    name: 'sigil:shared-runtime',
    async resolveId(source, importer, options) {
      if (importer === undefined || !RUNTIME_IMPORT.test(source) || !within(importer)) {
        return null;
      }

      return this.resolve(source, from, { ...options, skipSelf: true });
    },
  };
}

/**
 * Writes the generated executable the bundle is built from.
 *
 * @param app - The app.
 * @param tree - The tree to bake in.
 * @returns Where it was written.
 */
function entryLocation(app: DiscoveredApp, out: string, extension: boolean): GeneratedEntry {
  // named from the **output** rather than randomly, and that is a trade taken on
  // purpose. `mkdtempSync` was the first version and is unique per invocation,
  // which closes this defect and one more -- two builds of one app to one `--out`
  // -- at the cost of a directory name that differs every run. That name reaches
  // the sourcemap, where it is a `sources` entry, so a random one makes two
  // identical builds produce different bytes: this repo asserts its own build is
  // a byte-identical fixed point, and an app verifying a published artifact wants
  // the same property. It survived only because the toolchain builds with
  // `--no-sourcemap`, which is luck rather than design.
  //
  // A hash of the resolved output is deterministic and separates any two outputs
  // that do not collide, which real ones do not -- see `hash()` for why that is a
  // claim about accident rather than about possibility, and for the measurement
  // that made the first width wrong. What it does not separate is two builds of
  // one app to one `--out`, which are already fighting over every file they
  // write -- the entry is the least of what they would clobber -- so buying that
  // case with reproducibility would be paying for the wrong thing. That case is
  // also where the cleanup below is unreliable: two processes removing one
  // directory means one of the two `rmSync` calls can throw, and a swallowed
  // throw leaves it behind. Observed once in four runs, a few kB inside
  // `node_modules`, in a case whose bundle was already whichever process wrote
  // last.
  const dir = join(app.root, WORK_DIR, hash(resolve(out)));

  return {
    dir,
    ...(extension && { extension: join(dir, EXTENSION_FILE) }),
    file: join(dir, 'entry.mjs'),
  };
}

/**
 * Writes the generated entry into the directory named for it.
 *
 * Separate from naming it, and called *inside* the `try` that removes the
 * directory again, which is the whole reason for the split. Naming has to happen
 * first, because the path is `rolldown()`'s `input` -- but the **file** does not:
 * measured against rolldown 1.2.11, `rolldown()` resolves with an input that does
 * not exist yet and `write()` bundles it happily if it has appeared by then, so
 * long as the path is absolute, which this one is. A relative input fails either
 * way, which is what made the first measurement of this look like the opposite.
 *
 * So there is no window where a directory exists and nothing is bound to remove
 * it. That window was real before this split: `writeEntry()` ran before the
 * `try`, so any throw in between -- while the options object was still being
 * built, say -- leaked a directory. Unreachable through `sigil build`'s own
 * options, and closed rather than written down, because the fix turned out to be
 * moving two lines.
 *
 * @param at - Where the entry goes.
 * @param app - The app.
 * @param tree - The tree to bake in.
 * @param baked - What the config says to bake: the crash form, and the locale as
 * the bottom of the chain.
 */
function writeEntry(
  at: GeneratedEntry,
  app: DiscoveredApp,
  tree: ResolvedTree,
  baked: Pick<GenerateBinOptions, 'commandExtensions' | 'crashes' | 'defaultLocale' | 'extensions'>,
  wrap: boolean
): void {
  mkdirSync(at.dir, { recursive: true });

  const options: GenerateBinOptions = {
    ...baked,
    from: at.dir,
    schemaModule: app.entry,
    tree,
    version: app.manifest.version,
    wrap,
  };

  if (at.extension) {
    writeFileSync(at.extension, generateExtension(options), 'utf-8');
  }

  writeFileSync(
    at.file,
    generateBin({
      ...options,
      ...(at.extension && { extension: specifier(at.dir, at.extension) }),
    }),
    'utf-8'
  );
}

/**
 * A short, stable name for a path.
 *
 * Sixteen hex characters of SHA-256. It has to be the same for the same output
 * and different for a different one, and a truncated digest is both -- but only
 * up to a collision, and the width is the whole of what decides how near that
 * is. Twelve was the first answer and is **not** enough to say what the entry
 * above wants to say: 48 bits puts a birthday search at 2^24, and a search of
 * twenty million paths found `/tmp/sigil-c-10001357` and `/tmp/sigil-c-11986969`
 * sharing `94e17cf76917` in about ten seconds -- then built `two-trees` into both
 * and got `onlyB` in each, which is this defect back with two outputs that share
 * no file at all. Sixteen puts the same search at 2^32.
 *
 * What that buys is a guarantee about *accident*, and the claim is worth stating
 * no wider than that: a pair of real output directories will not collide, and a
 * pair constructed on purpose still can at any width short of the whole digest.
 * The whole digest is not the answer because this is a directory name somebody
 * reads in a stack trace, and the failure it would be closing is somebody
 * deliberately corrupting their own build.
 *
 * `node:crypto` rather than a hand-rolled hash for the reason this package takes
 * dependencies at all: it is already there.
 *
 * @param value - The path to name.
 * @returns Sixteen hex characters.
 */
export function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}
