/**
 * `@ttylabs/sigil/internal/addon`: what a packaged binary runs to load an N-API addon it carries
 * (SIG-1246).
 *
 * `process.dlopen()` loads from a real file and nothing else, so an addon embedded in a binary has
 * to be written out before it is loaded. `sigil package` makes a module for each `.node` file the
 * bundle reaches and that module calls `loadAddon()` with the file's name, its SHA-256, its size
 * and a function that hands back the bytes -- `node:sea`'s `getRawAsset()` under Node, a file
 * embedded by `bun build --compile` under Bun. Everything else is decided here, once, for both
 * runtimes.
 *
 * The file goes in the user's cache directory, named by a hash of its bytes, and is **checked on
 * every start rather than trusted**: a file of the right size and the wrong content is written
 * again, as is a truncated one. That is what a name alone cannot say -- Bun's own extraction
 * checks the size and loads a file corrupted in place (measured). It is written to a temporary name
 * and renamed, so a second instance starting at the same moment, or a crash in the middle of a
 * write, never leaves a half-written file under the real name; and a cache directory is not a
 * temporary directory, so there is nothing to leave behind on every run and nothing for a
 * `noexec` mount of `/tmp` to refuse.
 *
 * A binary also carries **every** addon its dependency tree holds for its target (SIG-1258), and
 * `installAddonHook()` redirects a load of one to the embedded copy: the path a package computed at
 * run time names a file that is not there, so `findAddon()` matches it by package-relative suffix
 * and `loadEmbedded()` hands the bytes to `loadAddon()`. The hook asks only when normal resolution
 * failed, so a file on disk loads as it always did. What a package finds by looking at the disk
 * before it requires (`node-gyp-build`, `bindings`) is not a load and no hook sees it.
 *
 * A **built** app -- `sigil build`, a directory of modules and no binary -- installs the same kind of
 * hook with `installBuildHook()` (SIG-1261), over the files `build.addons` copied beside the output
 * and over the names its inlined packages declare. It answers from a file on disk, so nothing is
 * extracted and nothing is written to the cache.
 *
 * Not for apps: the `internal/` segment says so, and `@ttylabs/cli` pins the exact version of this
 * package it was built against. It imports `node:` modules and `../paths.js` and nothing else, so
 * it is zero-dependency like the rest of the package.
 */

import { cache } from '../paths.js';
import { CLIError } from '../util/cli-error.js';
import { escapeControls } from '../util/escape-controls.js';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** What `loadAddon()` is given beside the addon itself, for a test to say where and how. */
export interface AddonOptions {
  /** Where an addon is written, instead of `<cache>/sigil/addons`. */
  readonly dir?: string;
  /** What loads the file, instead of `process.dlopen()`. */
  readonly dlopen?: (module: { exports: unknown }, file: string) => void;
}

/** How many hex digits of the hash are in the file's name: 64 bits, which is a name and not a check. */
const NAME_DIGITS = 16;

/**
 * Whether the file at a path is the addon: the size, and then the bytes.
 *
 * Never throws, since a file that cannot be read is a file that is not the addon.
 *
 * @param file - The path.
 * @param hash - The SHA-256 of what it should hold, as hex.
 * @param size - How many bytes that is.
 * @returns Whether it is.
 */
function holds(file: string, hash: string, size: number): boolean {
  try {
    return (
      statSync(file).size === size &&
      createHash('sha256').update(readFileSync(file)).digest('hex') === hash
    );
  } catch {
    return false;
  }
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
export function extractAddon(
  name: string,
  hash: string,
  size: number,
  bytes: () => ArrayBuffer | Uint8Array,
  options: AddonOptions = {}
): string {
  const dir = options.dir ?? cache('sigil', 'addons');

  if (dir === undefined) {
    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: there is no cache directory to write it to. Set XDG_CACHE_HOME to a directory that can be written to.`
    );
  }

  const file = join(dir, `${name}-${hash.slice(0, NAME_DIGITS)}.node`);

  if (holds(file, hash, size)) {
    return file;
  }

  const data = new Uint8Array(bytes());

  // the binary's own copy against what the build recorded, so a file is never written under a
  // name that does not describe it -- which is also what lets a later start trust the name to
  // find it and the hash to check it
  if (data.byteLength !== size || createHash('sha256').update(data).digest('hex') !== hash) {
    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: the copy inside this program is not the one it was built with. It is damaged, so install it again.`
    );
  }

  // unique per process and per call, so two instances writing at once write two files and the
  // rename decides which is the file -- both hold the same bytes
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;

  try {
    mkdirSync(dir, { mode: 0o700, recursive: true });
    // `wx`: a file already there is somebody else's, and is never written through
    writeFileSync(temp, data, { flag: 'wx', mode: 0o700 });
    renameSync(temp, file);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // nothing to remove, which is the ordinary reason this fails
    }

    // Windows refuses to replace a file that is loaded, and a second instance that got there
    // first has loaded exactly the file wanted: the failure is not one
    if (holds(file, hash, size)) {
      return file;
    }

    throw new CLIError(
      `Cannot load the native addon ${escapeControls(name)}: it could not be written to ${escapeControls(dir)}${
        error instanceof Error ? ` (${escapeControls(error.message)})` : ''
      }. Set XDG_CACHE_HOME to a directory that can be written to.`,
      { cause: error }
    );
  }

  return file;
}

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
export function loadAddon(
  name: string,
  hash: string,
  size: number,
  bytes: () => ArrayBuffer | Uint8Array,
  options: AddonOptions = {}
): unknown {
  const file = extractAddon(name, hash, size, bytes, options);
  const module: { exports: unknown } = { exports: {} };

  (options.dlopen ?? ((m, f) => process.dlopen(m, f)))(module, file);

  return module.exports;
}

/** Where a Bun binary's per-target prelude puts the addons it embeds, for the helper to read. */
export const ADDON_REGISTRY_KEY: string = '@ttylabs/sigil.addons';
const REGISTRY = Symbol.for(ADDON_REGISTRY_KEY);

/** Where the helper leaves what a Node single executable's own `require` asks when it refuses. */
const FALLBACK_KEY = '@ttylabs/sigil.require';
const FALLBACK = Symbol.for(FALLBACK_KEY);

/** The name of the single-executable asset that lists the addons a Node binary carries. */
export const ADDON_MANIFEST = 'sigil-addons.json';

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

/** The two things this reads off the `node:sea` module. */
interface Sea {
  getRawAsset(key: string): ArrayBuffer;
  isSea(): boolean;
}

let cached: readonly EmbeddedAddon[] | undefined;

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
export function embeddedAddons(): readonly EmbeddedAddon[] {
  if (cached !== undefined) {
    return cached;
  }

  const registered = (globalThis as Record<symbol, unknown>)[REGISTRY];
  if (Array.isArray(registered)) {
    return (cached = registered as EmbeddedAddon[]);
  }

  try {
    const sea = process.getBuiltinModule?.('node:sea') as Sea | undefined;

    if (sea?.isSea()) {
      const manifest = JSON.parse(
        Buffer.from(sea.getRawAsset(ADDON_MANIFEST)).toString('utf-8')
      ) as AddonManifestEntry[];

      return (cached = manifest.map((entry) => ({
        ...entry,
        read: () => sea.getRawAsset(entry.asset),
      })));
    }
  } catch {
    // no such asset: a binary with no addons, which has none to answer for
  }

  return (cached = []);
}

/**
 * Registers the addons a binary carries, as the Bun prelude `sigil package` writes for each target
 * does by setting the global `ADDON_REGISTRY_KEY` names -- the first module the binary runs. This is
 * the same thing as a function, for a test and for anything that has the list in hand.
 *
 * @param addons - What the binary embeds.
 */
export function embedAddons(addons: readonly EmbeddedAddon[]): void {
  (globalThis as Record<symbol, unknown>)[REGISTRY] = addons;
  cached = undefined;
}

/**
 * What `findAddon()` needs to know about an addon to say whether a request is for it: the package
 * and the path in it, whether it is the package's `main`, and the hash that tells two copies of one
 * path apart. A binary's addon carries more, and so does a built app's.
 */
export type AddonLocation = Pick<EmbeddedAddon, 'hash' | 'main' | 'package' | 'path'>;

/** A path as this reads one: `/` for a separator, whatever the platform wrote. */
function slashed(path: string): string {
  return path.replaceAll('\\', '/');
}

/**
 * The package a path's directory part says it is in: what follows its last `node_modules`, or for
 * a specifier that is not a path, what it starts with.
 *
 * @param directory - The part of a request before the addon's own path, with its trailing `/`.
 * @param bare - Whether the request is a specifier rather than a path.
 * @returns The package name, or `undefined` when the directory does not name one.
 */
function packageNamed(directory: string, bare: boolean): string | undefined {
  const parts = directory.split('/').filter(Boolean);
  const at = parts.lastIndexOf('node_modules');
  const rest = at === -1 ? (bare ? parts : []) : parts.slice(at + 1);
  const first = rest[0];

  return first === undefined
    ? undefined
    : first.startsWith('@')
      ? rest.slice(0, 2).join('/')
      : first;
}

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
export function findAddon(request: string, parent?: string): EmbeddedAddon | undefined;
export function findAddon<T extends AddonLocation>(
  request: string,
  parent: string | undefined,
  addons: readonly T[]
): T | undefined;
export function findAddon(
  request: string,
  parent?: string,
  addons: readonly AddonLocation[] = embeddedAddons()
): AddonLocation | undefined {
  if (!addons.length) {
    return undefined;
  }

  if (!request.endsWith('.node')) {
    return addons.find((addon) => addon.main === true && addon.package === request);
  }

  let from = request.replace(/^file:\/\//, '');
  if (parent !== undefined && (request.startsWith('./') || request.startsWith('../'))) {
    from = `${slashed(parent.replace(/^file:\/\//, ''))}/../${request}`;
  }

  // collapse `.` and `..` by hand: the file is not there to ask `path.resolve()` about, and the
  // platform's own `resolve()` would put a drive letter in front of a path that has none
  const parts: string[] = [];
  for (const part of slashed(from).split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.' && part !== '') {
      parts.push(part);
    }
  }
  const joined = parts.join('/');

  // a specifier that is not a path starts with the package it asks, and a path may run through its
  // `node_modules`: either way a request that says whose file it wants is not answered with another
  // package's -- a missing file of one package loading a different package's binary is worse than
  // the `MODULE_NOT_FOUND` it would have been
  const bare = !/^(?:\.{1,2}\/|[/\\]|[A-Za-z]:|file:)/.test(request);
  const hits = addons
    .filter((addon) => {
      if (joined !== addon.path && !joined.endsWith(`/${addon.path}`)) {
        return false;
      }

      const claimed = packageNamed(joined.slice(0, joined.length - addon.path.length), bare);
      // a path through a `node_modules` that no embedded package is named for is not evidence: a
      // binary installed with npm runs from one, and its own computed paths run through it
      return (
        claimed === undefined ||
        claimed === addon.package ||
        (!bare && !addons.some((other) => other.package === claimed))
      );
    })
    .sort((one, other) => other.path.length - one.path.length);
  const best = hits[0];

  if (best === undefined) {
    return undefined;
  }

  const rivals = hits.filter(
    (addon) => addon.path.length === best.path.length && addon.hash !== best.hash
  );

  if (rivals.length) {
    throw new CLIError(
      `Cannot tell which native addon ${escapeControls(request)} is: ${[best, ...rivals]
        .map((addon) => `${addon.package}/${addon.path}`)
        .join(
          ', '
        )} all end the same way, and a program that is packaged has no package directory to tell them apart.`
    );
  }

  return best;
}

/**
 * Loads an addon the binary carries, writing it to the cache first if it has to.
 *
 * @param addon - The addon.
 * @param options - Where to write it, and what loads it.
 * @returns Its exports.
 */
export function loadEmbedded(addon: EmbeddedAddon, options: AddonOptions = {}): unknown {
  return loadAddon(addon.name, addon.hash, addon.size, addon.read, options);
}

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
export function requireAddon(packageName: string, path: string, version?: string): unknown {
  const mine = carriedFor(packageName, version);
  const addon = mine.find((one) => one.path === path);

  if (addon === undefined) {
    throw Object.assign(
      new Error(
        `Cannot find module '${escapeControls(packageName)}/${escapeControls(path)}': this binary was not packaged with the native addon, which is for another platform`
      ),
      { code: 'MODULE_NOT_FOUND' }
    );
  }

  // two copies the version does not tell apart are refused rather than picked between
  assertOneCopy(packageName, addon, mine);
  return loadEmbedded(addon);
}

/**
 * What `loadEmbedded()` does for a path: the file the addon is written to, which holds exactly it.
 *
 * @param addon - The addon.
 * @param options - Where to write it.
 * @returns Its path.
 */
function extractEmbedded(addon: EmbeddedAddon, options: AddonOptions = {}): string {
  return extractAddon(addon.name, addon.hash, addon.size, addon.read, options);
}

/** The platform, architecture and C library as `node-gyp-build` reads them. */
function prebuildTarget(): { arch: string; armv: string; libc: string; platform: string } {
  const arch = process.arch;
  const platform = process.platform;
  const variables = (process.config as { variables?: { arm_version?: string } } | undefined)
    ?.variables;

  return {
    arch,
    armv: process.env.ARM_VERSION || (arch === 'arm64' ? '8' : variables?.arm_version) || '',
    libc:
      process.env.LIBC ||
      (platform === 'linux' && existsSync('/etc/alpine-release') ? 'musl' : 'glibc'),
    platform,
  };
}

/** What `parseTags()` reads off a prebuild's file name: `node.napi.glibc.node`, `node.abi115.node`. */
interface PrebuildTags {
  abi?: string;
  armv?: string;
  libc?: string;
  napi?: boolean;
  runtime?: string;
  specificity: number;
  uv?: string;
}

/** `node-gyp-build`'s `parseTags()`: what a file name says about the runtime it is for. */
function parseTags(file: string): PrebuildTags | undefined {
  const parts = file.split('.');
  const tags: PrebuildTags = { specificity: 0 };

  if (parts.pop() !== 'node') {
    return undefined;
  }

  for (const tag of parts) {
    if (tag === 'node' || tag === 'electron' || tag === 'node-webkit') {
      tags.runtime = tag;
    } else if (tag === 'napi') {
      tags.napi = true;
    } else if (tag.startsWith('abi')) {
      tags.abi = tag.slice(3);
    } else if (tag.startsWith('uv')) {
      tags.uv = tag.slice(2);
    } else if (tag.startsWith('armv')) {
      tags.armv = tag.slice(4);
    } else if (tag === 'glibc' || tag === 'musl') {
      tags.libc = tag;
    } else {
      continue;
    }

    tags.specificity++;
  }

  return tags;
}

/** What one embedded file is, where `node-gyp-build` looks for it. */
interface Prebuild {
  readonly addon: EmbeddedAddon;
  /** What is before `prebuilds/` or `build/`: where in the package the directory is. */
  readonly prefix: string;
  /** `build/Release`, or `prebuilds/<tuple>`. */
  readonly place: string;
}

/**
 * Which of a package's addons `node-gyp-build` would load, by its own rules.
 *
 * `build/Release` and then `build/Debug` first unless `PREBUILDS_ONLY` is set, then the
 * `prebuilds/<platform>-<arch>` directory -- a single-architecture one before a universal one -- and in
 * it the file whose tags (`node.napi.glibc.node`) fit the runtime best: the runtime itself before
 * a `napi` one, an `abi` before either, then the most tags. The binary carries only what fits its
 * target, so this is the choice among those. A package with more than one such directory is read
 * at the one the caller's `dir` ends with, and otherwise at the shallowest.
 *
 * @param addons - The addons of the package that asked.
 * @param dir - What it passed.
 * @returns The addon, or `undefined` when none fits.
 */
function choosePrebuild(addons: readonly EmbeddedAddon[], dir: string): EmbeddedAddon | undefined {
  const { arch, armv, libc, platform } = prebuildTarget();
  const abi = process.versions.modules;
  const uv = (process.versions.uv ?? '').split('.')[0];
  const found: Prebuild[] = [];

  for (const addon of addons) {
    const match =
      /^(?:(.*)\/)?((?:build\/(?:Release|Debug))|(?:prebuilds\/[^/]+))\/[^/]+\.node$/.exec(
        addon.path
      );

    if (match?.[2] !== undefined) {
      found.push({ addon, place: match[2], prefix: match[1] ?? '' });
    }
  }

  const from = slashed(dir).replace(/\/+$/, '');
  const prefixes = [...new Set(found.map((one) => one.prefix))].sort((a, b) => {
    const named = (prefix: string): number =>
      prefix !== '' && (from === prefix || from.endsWith(`/${prefix}`)) ? 0 : 1;
    const depth = (prefix: string): number => (prefix === '' ? 0 : prefix.split('/').length);

    // the directory `dir` names, the longest of them first, and otherwise the fewest segments
    return named(a) - named(b) || (named(a) === 0 ? b.length - a.length : depth(a) - depth(b));
  });

  // one directory, as the original looks in one: the one `dir` names, else the shallowest. A miss
  // there is a miss, and not a reason to take what is in a directory further down
  const prefix = prefixes[0];

  if (prefix !== undefined) {
    const here = found.filter((one) => one.prefix === prefix);

    if (!process.env.PREBUILDS_ONLY) {
      for (const place of ['build/Release', 'build/Debug']) {
        const first = here
          .filter((one) => one.place === place)
          .map((one) => one.addon)
          .sort((a, b) => (a.path < b.path ? -1 : 1))[0];

        if (first) {
          return first;
        }
      }
    }

    const tuples = [...new Set(here.map((one) => one.place))]
      .filter((place) => place.startsWith('prebuilds/'))
      .map((place) => {
        const [os, architectures, ...more] = place.slice('prebuilds/'.length).split('-');
        return { architectures: (architectures ?? '').split('+'), more, os, place };
      })
      .filter(
        (tuple) =>
          tuple.more.length === 0 &&
          tuple.os === platform &&
          tuple.architectures.every(Boolean) &&
          tuple.architectures.includes(arch)
      )
      .sort((a, b) => a.architectures.length - b.architectures.length);
    const tuple = tuples[0];

    if (tuple === undefined) {
      return undefined;
    }

    const candidates = here
      .filter((one) => one.place === tuple.place)
      .map((one) => ({ addon: one.addon, tags: parseTags(one.addon.path.split('/').pop() ?? '') }))
      .filter((one): one is { addon: EmbeddedAddon; tags: PrebuildTags } => {
        const tags = one.tags;

        return (
          tags !== undefined &&
          (tags.runtime === undefined || tags.runtime === 'node') &&
          !(tags.abi && tags.abi !== abi && !tags.napi) &&
          !(tags.uv && tags.uv !== uv) &&
          !(tags.armv && tags.armv !== armv) &&
          !(tags.libc && tags.libc !== libc)
        );
      })
      .sort((a, b) => {
        if (a.tags.runtime !== b.tags.runtime) {
          return a.tags.runtime === 'node' ? -1 : 1;
        }
        if (a.tags.abi !== b.tags.abi) {
          return a.tags.abi ? -1 : 1;
        }
        if (a.tags.specificity !== b.tags.specificity) {
          return a.tags.specificity > b.tags.specificity ? -1 : 1;
        }
        return 0;
      });

    if (candidates[0]) {
      return candidates[0].addon;
    }
  }

  return undefined;
}

/**
 * Refuses to pick between two copies of one package.
 *
 * Two installed versions of a package are two directories and one name, and a module made for the
 * name cannot say which version asked: one version's JavaScript would run over the other's binary,
 * and a layout or a tag that changed between them is exactly when the two are not interchangeable.
 * So a package that carries more than one version is refused, and so is one version that carries one
 * path with different contents (the same refusal `findAddon()` makes for two packages).
 *
 * @param packageName - The package that asked.
 * @param chosen - What was picked for it.
 * @param mine - What the package carries.
 * @throws An `Error` when the package is carried twice.
 */
function assertOneCopy(
  packageName: string,
  chosen: EmbeddedAddon,
  mine: readonly EmbeddedAddon[]
): void {
  const versions = [...new Set(mine.map((one) => one.version))].filter(
    (version): version is string => version !== undefined
  );

  if (
    versions.length > 1 ||
    mine.some((one) => one.path === chosen.path && one.hash !== chosen.hash)
  ) {
    throw new Error(
      `Cannot tell which copy of ${escapeControls(packageName)} asked for ${escapeControls(chosen.path)}: this program carries it twice${versions.length > 1 ? ` (${versions.map((one) => escapeControls(one)).join(', ')})` : ' with different contents'}, and a packaged program has no directory to tell them apart.`
    );
  }
}

/**
 * What the binary carries of one version of a package: what `requireAddon()`, `gypBuild()` and
 * `bindingsFor()` choose among.
 *
 * Two installed versions of a package are one name, so a module made for one asks by its version
 * too. A module made before the version was passed, and an addon listed without one, match any.
 *
 * @param packageName - The package.
 * @param version - Its version, as the module that asks was made with.
 * @returns The addons.
 */
function carriedFor(packageName: string, version: string | undefined): EmbeddedAddon[] {
  return embeddedAddons().filter(
    (one) =>
      one.package === packageName &&
      (version === undefined || one.version === undefined || one.version === version)
  );
}

/** What `gypBuild()` answers with: the `node-gyp-build` function, and its two ways of naming a file. */
export interface GypBuild {
  (dir?: string): unknown;
  /** The path of the file, written out of the binary. */
  path(dir?: string): string;
  /** The same as `path()`. */
  resolve(dir?: string): string;
}

/** Whoever asked, and what that package carries, for the line that says there is nothing to load. */
function carriedBy(addons: readonly EmbeddedAddon[]): string {
  return addons.length
    ? addons.map((one) => escapeControls(one.path)).join(', ')
    : 'no native addon for this platform';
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
export function gypBuild(packageName: string, version?: string): GypBuild {
  const choose = (dir?: string): EmbeddedAddon => {
    const mine = carriedFor(packageName, version);
    const given = dir === undefined || dir === '' ? '.' : dir;
    const found = choosePrebuild(mine, given);

    if (found !== undefined) {
      assertOneCopy(packageName, found, mine);
      return found;
    }

    const { arch, armv, libc, platform } = prebuildTarget();
    const target = [
      `platform=${platform}`,
      `arch=${arch}`,
      'runtime=node',
      `abi=${process.versions.modules}`,
      `uv=${(process.versions.uv ?? '').split('.')[0]}`,
      armv ? `armv=${armv}` : '',
      `libc=${libc}`,
      `node=${process.versions.node}`,
    ]
      .filter(Boolean)
      .join(' ');

    throw new Error(
      `No native build was found for ${target}\n    in: ${escapeControls(packageName)}, which carries ${carriedBy(mine)}\n    loaded from: ${escapeControls(given)}\n`
    );
  };

  const path = (dir?: string): string => extractEmbedded(choose(dir));

  return Object.assign((dir?: string): unknown => loadEmbedded(choose(dir)), {
    path,
    resolve: path,
  });
}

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
export function bindingsFor(packageName: string, version?: string): Bindings {
  return (options) => {
    const given = typeof options === 'string' ? { bindings: options } : (options ?? {});
    const name = given.bindings ?? 'bindings.node';
    const wanted = name.endsWith('.node') ? name : `${name}.node`;
    const node = process.versions.node;
    const { arch, platform } = process;
    const places = [
      'build',
      'build/Debug',
      'build/Release',
      'out/Debug',
      'Debug',
      'out/Release',
      'Release',
      'build/default',
      `${process.env.NODE_BINDINGS_COMPILED_DIR || 'compiled'}/${node}/${platform}/${arch}`,
      'addon-build/release/install-root',
      'addon-build/debug/install-root',
      'addon-build/default/install-root',
      `lib/binding/node-v${process.versions.modules}-${platform}-${arch}`,
    ];
    const mine = carriedFor(packageName, version);
    // where the file is among the places bindings tries, and how deep the module root would have
    // to be for that to be so. The root is not known in a bundle, so the shallowest is taken, as
    // the original would for a package whose own root is there: a file in a directory further
    // down is another module's, which bindings does not look in
    const place = (addon: EmbeddedAddon): { depth: number; rank: number } | undefined => {
      const parts = addon.path.split('/');

      if (parts.pop() !== wanted) {
        return undefined;
      }

      const directory = parts.join('/');
      const rank = places.findIndex((at) => directory === at || directory.endsWith(`/${at}`));

      return rank === -1
        ? undefined
        : { depth: parts.length - (places[rank] as string).split('/').length, rank };
    };
    const found = mine
      .flatMap((addon) => {
        const at = place(addon);
        return at === undefined ? [] : [{ addon, ...at }];
      })
      .sort((a, b) => a.depth - b.depth || a.rank - b.rank)[0];

    if (found === undefined) {
      const tries = places.map((place) => `${escapeControls(packageName)}/${place}/${wanted}`);

      throw Object.assign(
        new Error(
          `Could not locate the bindings file. Tried:\n${tries.map((one) => ` → ${one}`).join('\n')}\n  This program carries: ${carriedBy(mine)}`
        ),
        { tries }
      );
    }

    assertOneCopy(packageName, found.addon, mine);

    if (given.path) {
      return extractEmbedded(found.addon);
    }

    const exports = loadEmbedded(found.addon);

    if (exports !== null && typeof exports === 'object' && Object.isExtensible(exports)) {
      Object.assign(exports, { path: extractEmbedded(found.addon) });
    }

    return exports;
  };
}

/** What `node:module` is, for the two things this reads off it. */
type ModuleBuiltin = typeof import('node:module') & {
  _nodeModulePaths?: (directory: string) => string[];
  _resolveFilename?: (
    request: string,
    parent?: { filename?: string; paths?: string[] },
    ...rest: unknown[]
  ) => string;
};

/**
 * What a hook answers a resolution that failed with: a file to load instead, or the files to
 * resolve it again from -- as if each were what asked.
 */
export type Answer = string | { readonly from: readonly string[] };

/**
 * Hooks the runtime's own resolution, so that what it cannot find is answered from somewhere else
 * (SIG-1258, SIG-1261). The one mechanism both hooks below share, and the one place it is written.
 *
 * - **Both**: a patched `Module._resolveFilename()`, which is what `require()` and `require.resolve()`
 *   call -- on Node 22, and 24 before 24.16, `require.resolve()` reaches nothing else -- and which Bun
 *   honors for `require()` and `createRequire()` inside a compiled binary, a bare package name
 *   included. `Bun.plugin()` was tried first and sees `.node` paths but not a name that does not resolve.
 * - **Node**: also `Module.registerHooks()`, which is the only one that sees an `import`, and a
 *   `require()` on the lines that route it through the hooks. Bun has no seam for an `import`.
 *
 * `process.dlopen()` is not a seam on either runtime -- measured, neither's loader calls it through
 * the property -- and nothing here patches it. What resolves is answered as it always was: this asks
 * only when the runtime threw.
 *
 * @param answer - What to do about a request that failed, given the request and the file or URL
 *   that made it. `undefined` leaves the failure as it was.
 * @returns `'node'` or `'bun'` for the runtime it hooked, and `undefined` when there was nothing to hook.
 */
function hookResolution(
  answer: (request: string, parent?: string) => Answer | undefined
): 'bun' | 'node' | undefined {
  const Module = process.getBuiltinModule?.('node:module') as ModuleBuiltin | undefined;

  if (Module === undefined) {
    return undefined;
  }

  // a retry that asks a `require` is a resolution this hook sees too, and a failure of that one is the
  // answer rather than a reason to ask again
  let retrying = false;

  // `_resolveFilename()` is what `require()` and `require.resolve()` call by property on every Node
  // line, and on Bun, a bare package name included; `Bun.plugin()` was tried first and sees `.node`
  // paths but not a name that does not resolve (measured, 1.4.4). On Node 22 -- and 24 before 24.16 --
  // `require.resolve()` never reaches `registerHooks()`, so this is the only seam that sees the lookup
  // a package makes with `createRequire(import.meta.url).resolve()` (CI, node 22)
  const original = Module._resolveFilename;

  if (original !== undefined) {
    Module._resolveFilename = function (request, parent, ...rest) {
      try {
        return original.call(this, request, parent, ...rest);
      } catch (error) {
        if (retrying) {
          throw error;
        }

        const found = typeof request === 'string' ? answer(request, parent?.filename) : undefined;

        if (typeof found === 'string') {
          return found;
        }

        for (const from of found?.from ?? []) {
          try {
            return original.call(
              this,
              request,
              { ...parent, filename: from, paths: Module._nodeModulePaths?.(dirname(from)) },
              ...rest
            );
          } catch {
            // the next place it may be
          }
        }

        throw error;
      }
    };
  }

  if (process.versions.bun !== undefined) {
    return original === undefined ? undefined : 'bun';
  }

  Module.registerHooks?.({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if (retrying) {
          throw error;
        }

        const found = answer(specifier, context.parentURL);

        if (typeof found === 'string') {
          return { shortCircuit: true, url: pathToFileURL(found).href };
        }

        for (const from of found?.from ?? []) {
          try {
            // an `import` is resolved from the parent the context names
            return next(specifier, { ...context, parentURL: pathToFileURL(from).href });
          } catch {
            // and a `require()` is not: its parent is the module that called it, whatever the
            // context says (measured, 26.15), so it is asked of a `require` made for the file
          }

          try {
            retrying = true;

            return {
              shortCircuit: true,
              url: pathToFileURL(Module.createRequire(from).resolve(specifier)).href,
            };
          } catch {
            // the next place it may be
          } finally {
            retrying = false;
          }
        }

        throw error;
      }
    },
  });

  return 'node';
}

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
export function installAddonHook(): void {
  const addons = embeddedAddons();

  if (!addons.length) {
    return;
  }

  const answer = (request: string, parent?: string): string | undefined => {
    const addon = findAddon(request, parent, addons);
    return addon === undefined
      ? undefined
      : extractAddon(addon.name, addon.hash, addon.size, addon.read);
  };

  /** Whether a request is for something a binary may carry: a `.node` file, or a package named for one. */
  const asks = (request: string): boolean =>
    request.endsWith('.node') || addons.some((addon) => addon.main && addon.package === request);

  const hooked = hookResolution((request, parent) =>
    asks(request) ? answer(request, parent) : undefined
  );

  const Module = process.getBuiltinModule?.('node:module') as ModuleBuiltin | undefined;

  if (hooked === 'node' && Module !== undefined) {
    const real = Module.createRequire(process.execPath);

    // a single executable's own `require`, when it has refused: the bundle's wrapper passes the error
    (globalThis as Record<symbol, unknown>)[FALLBACK] = (
      request: string,
      error: unknown
    ): unknown => {
      const file = asks(request) ? answer(request) : undefined;

      if (file === undefined) {
        throw error;
      }

      return real(file);
    };
  }
}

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
export function installedPackage(from: string, name: string): string | undefined {
  for (let at = from; ; at = dirname(at)) {
    const candidate = join(at, 'node_modules', ...name.split('/'));

    if (existsSync(join(candidate, 'package.json'))) {
      return candidate;
    }

    if (dirname(at) === at) {
      return undefined;
    }
  }
}

/** The package a bare specifier is for, or `undefined` for a path, a URL or a builtin. */
function bareName(request: string): string | undefined {
  if (
    request === '' ||
    request.includes(':') ||
    request.startsWith('.') ||
    request.startsWith('/') ||
    request.startsWith('\\') ||
    request.startsWith('#')
  ) {
    return undefined;
  }

  const parts = request.split('/');
  return request.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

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
export function installBuildHook(hook: BuiltHook): void {
  const addons = (hook.addons ?? []).map((one) => ({ ...one, file: fileURLToPath(one.file) }));
  const needs = new Map(Object.entries(hook.needs ?? {}));
  const via = new Map(Object.entries(hook.via ?? {}));

  if (!addons.length && !needs.size) {
    return;
  }

  const base = dirname(fileURLToPath(hook.base));
  const located = new Map<string, string>();
  const installedReal = (from: string, name: string): string | undefined => {
    const found = installedPackage(from, name);

    try {
      return found === undefined ? undefined : realpathSync(found);
    } catch {
      return found;
    }
  };

  /** Where an inlined package is installed: from the app, or from what declares it. */
  const locate = (name: string, seen: Set<string> = new Set()): string | undefined => {
    const known = located.get(name);

    if (known !== undefined) {
      return known;
    }

    seen.add(name);

    let directory = installedReal(base, name);

    for (const declarer of directory === undefined ? (via.get(name) ?? []) : []) {
      const above = seen.has(declarer) ? undefined : locate(declarer, seen);
      directory = above === undefined ? undefined : installedReal(above, name);

      if (directory !== undefined) {
        break;
      }
    }

    if (directory !== undefined) {
      located.set(name, directory);
    }

    return directory;
  };

  hookResolution((request, parent) => {
    if (request.endsWith('.node') || addons.some((one) => one.main && one.package === request)) {
      const addon = findAddon(request, parent, addons);

      if (addon !== undefined) {
        return addon.file;
      }
    }

    const name = bareName(request);
    const declarers = name === undefined ? undefined : needs.get(name);

    return declarers === undefined
      ? undefined
      : {
          from: declarers.flatMap((declarer) => {
            const directory = locate(declarer);
            return directory === undefined ? [] : [join(directory, 'package.json')];
          }),
        };
  });
}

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
export const ADDON_REQUIRE_PRELUDE: string =
  'var require = (function (r) { var f = function require(id) { try { return r.apply(this, arguments); } catch (e) { var h = globalThis[Symbol.for(' +
  JSON.stringify(FALLBACK_KEY) +
  ')]; if (h !== undefined && e && e.code === "ERR_UNKNOWN_BUILTIN_MODULE" && typeof id === "string") { return h(id, e); } throw e; } }; return Object.assign(f, r); })(require);';
