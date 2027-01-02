/** What `loadAddon()` is given beside the addon itself, for a test to say where and how. */
export interface AddonOptions {
  /** Where an addon is written, instead of `<cache>/sigil/addons`. */
  readonly dir?: string;
  /** What loads the file, instead of `process.dlopen()`. */
  readonly dlopen?: (module: {
    exports: unknown;
  }, file: string) => void;
}
/**
 * Writes an addon where it can be loaded from, unless it is there already.
 *
 * @param name - What the file is called, without the hash or the extension.
 * @param hash - The SHA-256 of the addon, as hex.
 * @param size - How many bytes it is.
 * @param bytes - Reads the addon out of the binary. Not called when the file is already there.
 * @param options - Where to write it.
 * @returns The path of the file, which holds exactly the addon.
 * @throws A `CLIError`, when there is no directory to write to or the write fails.
 */
export declare function extractAddon(name: string, hash: string, size: number, bytes: () => ArrayBuffer | Uint8Array, options?: AddonOptions): string;
/**
 * Loads an N-API addon that the binary carries, writing it out first if it has to.
 *
 * What `require()` of the `.node` file answered when the package ran unpackaged.
 *
 * @param name - What the file is called, without the hash or the extension.
 * @param hash - The SHA-256 of the addon, as hex.
 * @param size - How many bytes it is.
 * @param bytes - Reads the addon out of the binary.
 * @param options - Where to write it, and what loads it.
 * @returns The addon's exports.
 * @throws A `CLIError` when the file cannot be written, and whatever `dlopen()` threw otherwise.
 */
export declare function loadAddon(name: string, hash: string, size: number, bytes: () => ArrayBuffer | Uint8Array, options?: AddonOptions): unknown;
/** Where a Bun binary's per-target prelude puts the addons it embeds, for the helper to read. */
export declare const ADDON_REGISTRY_KEY: string;
/** The name of the single-executable asset that lists the addons a Node binary carries. */
export declare const ADDON_MANIFEST = "sigil-addons.json";
/** One native addon a binary carries, and how to read its bytes. */
export interface EmbeddedAddon {
  /** The SHA-256 of the bytes, as hex. */
  readonly hash: string;
  /** Whether the package's `main` is this file, so that `require('<package>')` is it. */
  readonly main?: boolean;
  /** What the file is called, without the hash or the extension. */
  readonly name: string;
  /** The name of the package the file is in. */
  readonly package: string;
  /** Where it is in the package, with `/` for a separator whatever the platform. */
  readonly path: string;
  /** The version of the package the file is in, which tells two installed copies of it apart. */
  readonly version?: string;
  /** Reads the bytes out of the binary. */
  readonly read: () => ArrayBuffer | Uint8Array;
  /** How many bytes there are. */
  readonly size: number;
}
/** What `ADDON_MANIFEST` holds for each addon: an `EmbeddedAddon` with the bytes named, not read. */
export interface AddonManifestEntry {
  readonly asset: string;
  readonly hash: string;
  readonly main?: boolean;
  readonly name: string;
  readonly package: string;
  readonly path: string;
  readonly size: number;
  readonly version?: string;
}
/**
 * What this binary carries, which is whatever the build put in it for the platform it is for.
 *
 * Under Bun the binary's own prelude registers the list before anything else runs (it sets the
 * global that `ADDON_REGISTRY_KEY` names), because which files a Bun binary embeds is decided per target by what it imports. Under Node a
 * single executable carries `ADDON_MANIFEST` as an asset, and each addon is another. Anything else
 * -- an app that is not packaged -- carries nothing, and every function here is then a no-op.
 *
 * @returns The addons, empty when the program is not a packaged binary or carries none.
 */
export declare function embeddedAddons(): readonly EmbeddedAddon[];
/**
 * Registers the addons a binary carries, as the Bun prelude `sigil package` writes for each target
 * does by setting the global `ADDON_REGISTRY_KEY` names -- the first module the binary runs. This is
 * the same thing as a function, for a test and for anything that has the list in hand.
 *
 * @param addons - What the binary embeds.
 */
export declare function embedAddons(addons: readonly EmbeddedAddon[]): void;
/**
 * What `findAddon()` needs to know about an addon to say whether a request is for it: the package
 * and the path in it, whether it is the package's `main`, and the hash that tells two copies of one
 * path apart. A binary's addon carries more, and so does a built app's.
 */
export type AddonLocation = Pick<EmbeddedAddon, "hash" | "main" | "package" | "path">;
/**
 * Which embedded addon a request for a `.node` file, or for a package whose `main` is one, is for.
 *
 * What a package computes is relative to **where the bundle ran**, not to the build machine's
 * `node_modules`: `path.join(__dirname, 'native', 'x.node')` is the executable's directory in a Node
 * binary and `/$bunfs/root` in a Bun one. So an addon is found by what it is **in its package** --
 * the longest embedded `path` the request ends with, on a segment boundary. A request that names its package -- a specifier,
 * or a path through the `node_modules` of an embedded package -- is answered by that package's
 * addon and no other's. Two
 * packages with the same path are told apart by nothing a request carries when it names none, and
 * a request that matches both is an error rather than a guess.
 *
 * @param request - The specifier as written: a path, or a package name.
 * @param parent - The file asking, as a path or `file:` URL, to resolve a relative request against.
 * @param addons - What the binary carries.
 * @returns The addon, or `undefined` when none is the one asked for.
 * @throws A `CLIError` when two addons in different packages are equally the one asked for.
 */
export declare function findAddon(request: string, parent?: string): EmbeddedAddon | undefined;
export declare function findAddon<T extends AddonLocation>(request: string, parent: string | undefined, addons: readonly T[]): T | undefined;
/**
 * Loads an addon the binary carries, writing it to the cache first if it has to.
 *
 * @param addon - The addon.
 * @param options - Where to write it, and what loads it.
 * @returns Its exports.
 */
export declare function loadEmbedded(addon: EmbeddedAddon, options?: AddonOptions): unknown;
/**
 * What a module `sigil package` generates for a `.node` file the bundle reaches gives to `require()`.
 *
 * Exact, by package, path and version: the module knows all three, and two installed versions of a
 * package are one name and one path -- so without the version one copy's JavaScript could load the
 * other's binary. A binary that does not carry the file -- it is for another platform than the one
 * packaged for -- answers as a missing module does, which is what a platform switch written as a
 * chain of `try`s is waiting for.
 *
 * @param packageName - The package the file is in.
 * @param path - Where it is in the package.
 * @param version - The version of the package, which a module made before it was passed leaves out.
 * @returns The addon's exports.
 * @throws An error with the code `MODULE_NOT_FOUND`, when the binary does not carry the file, and
 * an `Error` when it carries two that the call cannot tell apart.
 */
export declare function requireAddon(packageName: string, path: string, version?: string): unknown;
/** What `gypBuild()` answers with: the `node-gyp-build` function, and its two ways of naming a file. */
export interface GypBuild {
  (dir?: string): unknown;
  /** The path of the file, written out of the binary. */
  path(dir?: string): string;
  /** The same as `path()`. */
  resolve(dir?: string): string;
}
/**
 * `node-gyp-build`, for the package `packageName`, answering from the binary (SIG-1258).
 *
 * `sigil package` replaces the `node-gyp-build` a package imports with a module that calls this
 * with that package's name. The package passes its `__dirname`, which says nothing in a bundle --
 * every module's is the executable's directory, or `/$bunfs/root` under Bun, measured on both -- so
 * what picks the package's files is **who imported**, known at build time, and not where.
 * `dir` is read only to choose between two directories of prebuilds in one package. Whatever fits is
 * written out of the binary and loaded; nothing that does is the error the original throws.
 *
 * Not carried over: `<NAME>_PREBUILD`, which names a directory on disk and so is the package's own
 * business, and the `prebuilds` next to the executable; `npm_config_arch` and `npm_config_platform`, which
 * name another machine than the one running; and Electron and NW.js, which a binary is neither of.
 * `load.parseTags` and the other helpers node-gyp-build exports for its own tests are not here.
 *
 * @param packageName - The package that imported `node-gyp-build`.
 * @param version - Its version, since two installed versions of it are one name.
 * @returns The function that package calls.
 */
export declare function gypBuild(packageName: string, version?: string): GypBuild;
/** What `bindings()` takes besides a name. */
export interface BindingsOptions {
  readonly bindings?: string;
  /** Answer with the path instead of the addon. */
  readonly path?: boolean;
}
/** What `bindingsFor()` answers with. */
export type Bindings = (options?: BindingsOptions | string) => unknown;
/**
 * `bindings`, for the package `packageName`, answering from the binary (SIG-1258).
 *
 * The real one finds the module's root by reading a stack trace and then walking up looking for a
 * `package.json`, which in a bundle is the bundle. Which package asked is known at build time instead:
 * the module `sigil package` puts in place of `bindings` is made for each importing package. The name
 * is looked for in the directories `bindings` tries, in the order it tries them, among what the
 * package carries; `bindings.getRoot` and `getFileName` are not here, nor are the `try` and
 * `module_root` options, `NODE_BINDINGS_ARROW` and the per-call `compiled`, `version`, `platform` and
 * `arch` options, which name places on disk or another machine.
 *
 * @param packageName - The package that imported `bindings`.
 * @param version - Its version, since two installed versions of it are one name.
 * @returns The function that package calls.
 * @throws An error with `tries` listing the places looked, as the original, when none holds the file.
 */
export declare function bindingsFor(packageName: string, version?: string): Bindings;
/**
 * What a hook answers a resolution that failed with: a file to load instead, or the files to
 * resolve it again from -- as if each were what asked.
 */
export type Answer = string | {
  readonly from: readonly string[];
};
/**
 * Makes a `.node` load that the bundle could not see answer from the binary (SIG-1258).
 *
 * Called once, by the first module a packaged program runs, and does nothing when the program
 * carries no addon. What it hooks is the runtime's own loader (`hookResolution()`), and under Node
 * a single executable's own `require` never reaches the loader at all, since it resolves builtins
 * and nothing else, so the bundle's `require` is wrapped (`ADDON_REQUIRE`) to ask this when it refuses.
 * The `resolve` hook returns `{ url, shortCircuit: true }` without a `format`: with
 * `format: 'commonjs'` the loader reads the real file as source and the load is a `SyntaxError`.
 *
 * A file that is on disk is loaded as it always was: the binary answers only for what the program
 * cannot find.
 */
export declare function installAddonHook(): void;
/** One addon a built app carries beside its entry. */
export interface BuiltAddon extends AddonLocation {
  /** Where the copy is, as the `file:` URL the build knows it by (`import.meta.ROLLUP_FILE_URL_*`). */
  readonly file: string;
}
/** What the hook a built app installs is given (SIG-1261). */
export interface BuiltHook {
  /**
   * The addons of the packages `build.addons` lists, which `sigil build` copied beside the output.
   * A request for one of them that nothing resolves is answered with the copy.
   */
  readonly addons?: readonly BuiltAddon[];
  /** The module that installs the hook, as `import.meta.url`, which is where the app is looked for from. */
  readonly base: string;
  /**
   * The bare names an inlined package declares in its `dependencies` or `optionalDependencies`
   * that the bundle did not inline, each with the inlined packages that declare it.
   */
  readonly needs?: Readonly<Record<string, readonly string[]>>;
  /**
   * For a package `needs` names as a declarer, the inlined packages that declare it in turn, which
   * is how one that the app does not depend on directly is found: through whatever depends on it.
   */
  readonly via?: Readonly<Record<string, readonly string[]>>;
}
/**
 * Finds an installed package the way node does: in the `node_modules` of the directory it is asked
 * from and of each directory above it. A package is there when its manifest is, and what is
 * returned is the directory as it is spelled in the `node_modules`, which under pnpm is a link.
 *
 * @param from - The directory to start from.
 * @param name - The package.
 * @returns Its directory, or `undefined` when no `node_modules` up to the root holds it.
 */
export declare function installedPackage(from: string, name: string): string | undefined;
/**
 * Makes a built app find what its inlined packages look for at run time (SIG-1261).
 *
 * A package the bundle inlined runs from `dist/`, and a name it resolves when it runs -- the
 * `createRequire(import.meta.url).resolve('<name>-<platform>-<arch>')` of a package that picks a
 * platform's addon -- is looked for from there. It is not found: under pnpm a package's own
 * dependencies are beside **its** directory in the store and nowhere the output is, and a name
 * built at run time is in no graph a build reads. So when a resolution fails, this answers from
 * two places, and only then:
 *
 * 1. **An addon of a package `build.addons` listed.** The build copied the `.node` files of that
 *    package's installed tree beside the output, and a request for one -- by path, or by the name of
 *    a package whose `main` is one -- is answered with the copy (`findAddon()`, as a binary does).
 *    Nothing is extracted and nothing is checked: the file is the app's own, installed with the
 *    chunks beside it.
 * 2. **A dependency an inlined package declares.** The retry is from the installed directory of
 *    the package that declares the name, which is where a package manager put it. That package is
 *    found by name, from the directory the app is in, and its real path is what the retry starts
 *    from: under pnpm it is the store's, where the declared packages are siblings. Nothing is
 *    guessed from source or from a `.node` file's presence, and it is a fact about the
 *    manifests, so it serves any package that resolves its own dependency late, addon or not.
 *
 * Does nothing when it is given neither, and the build gives it neither when nothing is inlined that
 * needs it: an app that does not need it installs no hook and imports no part of this.
 *
 * @param hook - What the build found.
 */
export declare function installBuildHook(hook: BuiltHook): void;
/**
 * The code that wraps a Node single executable's `require`, which `sigil package` puts at the top of
 * the bundle (SIG-1258).
 *
 * The injected `require` resolves builtins and nothing else, so `require('<anywhere>/x.node')` throws
 * `ERR_UNKNOWN_BUILTIN_MODULE` before any loader hook can see it. The wrapper calls it as it always
 * did and, only when it refuses with that code, asks `installAddonHook()`'s answer for the request --
 * which hands the error back unless the binary carries what was asked for. A load that works costs one
 * `try`. It lives here rather than in the toolchain so that the symbol it reads is spelled once.
 */
export declare const ADDON_REQUIRE_PRELUDE: string;