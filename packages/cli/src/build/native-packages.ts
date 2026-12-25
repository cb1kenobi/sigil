/**
 * Which native addons a binary for a target carries, found from the app's dependency tree
 * (SIG-1258).
 *
 * `sigil package` used to carry the `.node` files the bundler reached through a literal `require()`.
 * A package that picks its addon some other way -- a computed path, `node-gyp-build`, a platform
 * package named in `optionalDependencies` and loaded by name -- had its addon missed. So the binary
 * carries **every `.node` file** of every package in the dependency tree that is for the target, and
 * at run time the loader is hooked to answer for them (`installAddonHook()` in
 * `@ttylabs/sigil/internal/addon`).
 *
 * The tree is what `package.json` says and what is installed, and nothing else: `dependencies` and
 * `optionalDependencies`, with an optional dependency treated exactly as a regular one, and never
 * `devDependencies`. A package that bundles itself with tsdown or rolldown declares no production
 * dependency at all and lists its platform packages as optional, so treating them as dependencies is
 * how they are found; there is no such thing as an optional dev dependency to tell the two apart.
 * Only what is **installed** is read -- a package manager skips the optional dependencies that are not
 * for the machine -- and a package is for a target when its `os`, `cpu` and `libc` say so, a field it
 * does not have saying nothing.
 */

import {
  type Addon,
  type Libc,
  addonKey,
  addonName,
  binaryKind,
  manifestVersion,
  targetLibc,
} from './addons.ts';
import { hostTarget, type Target } from './compile.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import {
  ADDON_REGISTRY_KEY,
  type AddonManifestEntry,
  installedPackage as installedAt,
} from '@ttylabs/sigil/internal/addon';
import { byCodeUnit } from '@ttylabs/sigil/reference';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

/** What a package says about where it runs. */
export interface PlatformFields {
  readonly cpu?: readonly string[];
  readonly libc?: readonly string[];
  readonly os?: readonly string[];
}

/** A package in the dependency tree, and the packages it names that are installed. */
export interface TreePackage {
  /** Where it is, with symlinks resolved. */
  readonly dir: string;
  /** What it says about where it runs. */
  readonly fields: PlatformFields;
  /** The file its `main` names, when that is a `.node` file. */
  readonly main: string | undefined;
  readonly name: string;
  /**
   * Its `optionalDependencies`, each with the installed package or `undefined` when it is not
   * installed -- which is what a package manager does with one that is not for the machine.
   */
  readonly optional: ReadonlyMap<string, TreePackage | undefined>;
  readonly version: string;
}

/** A `.node` file a binary for a target carries. */
export interface PackageAddon {
  /** The file, with symlinks resolved. */
  readonly file: string;
  /** Whether it is what `require('<package>')` is. */
  readonly main: boolean;
  /** The package it is in. */
  readonly package: string;
  /** Where it is in the package, with `/` for a separator. */
  readonly path: string;
  readonly version: string;
}

/** The names an operating system and architecture have in a manifest, as a `Target` spells them. */
const OS: Readonly<Record<Target['platform'], string>> = {
  darwin: 'darwin',
  linux: 'linux',
  windows: 'win32',
};

/**
 * Whether a manifest's `os`, `cpu` and `libc` are all satisfied by a target.
 *
 * npm's rule: a list with `!` entries is a deny list, and any other is an allow list. A field the
 * package does not have, or that is empty, says nothing. `libc` is only asked of a target that has
 * one, since a `Target` is a platform and an architecture and a Linux one's libc is decided rather
 * than read (`targetLibc()`).
 *
 * @param fields - What the package says.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary, or `undefined` when it has none to ask about.
 * @returns Whether the package is for the target.
 */
export function packageFits(
  fields: PlatformFields,
  target: Target,
  libc: Libc | undefined
): boolean {
  const allows = (list: readonly string[] | undefined, value: string): boolean => {
    if (!list?.length) {
      return true;
    }

    const denied = list.filter((one) => one.startsWith('!')).map((one) => one.slice(1));
    const allowed = list.filter((one) => !one.startsWith('!'));

    return !denied.includes(value) && (!allowed.length || allowed.includes(value));
  };

  return (
    allows(fields.os, OS[target.platform]) &&
    allows(fields.cpu, target.arch) &&
    (libc === undefined || allows(fields.libc, libc))
  );
}

/** A manifest's string-list fields, whatever else is in it. */
function listOf(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) && value.every((one) => typeof one === 'string')
    ? (value as string[])
    : typeof value === 'string'
      ? [value]
      : undefined;
}

/** Reads one package directory, or `undefined` when there is no manifest there that reads. */
function readPackage(dir: string):
  | (Omit<TreePackage, 'optional'> & {
      readonly optionalNames: readonly string[];
      readonly required: readonly string[];
    })
  | undefined {
  try {
    const real = realpathSync(dir);
    const manifest = JSON.parse(readFileSync(join(real, 'package.json'), 'utf-8')) as {
      cpu?: unknown;
      dependencies?: Record<string, unknown>;
      libc?: unknown;
      main?: unknown;
      name?: unknown;
      optionalDependencies?: Record<string, unknown>;
      os?: unknown;
      version?: unknown;
    };
    const main = typeof manifest.main === 'string' ? manifest.main : undefined;

    return {
      dir: real,
      fields: {
        cpu: listOf(manifest.cpu),
        libc: listOf(manifest.libc),
        os: listOf(manifest.os),
      },
      main: main?.endsWith('.node') ? main : undefined,
      name: typeof manifest.name === 'string' && manifest.name ? manifest.name : basename(real),
      optionalNames: Object.keys(manifest.optionalDependencies ?? {}),
      required: Object.keys(manifest.dependencies ?? {}),
      version: manifestVersion(manifest),
    };
  } catch {
    return undefined;
  }
}

/**
 * Every package in an app's dependency tree that is installed.
 *
 * @param root - The app's directory, whose own manifest starts the walk.
 * @param also - Packages to start from as well, by directory: the ones a bundle took code from.
 * @returns The packages, each once and in the order they were first reached. The app is not one.
 */
export function dependencyTree(root: string, also: readonly string[] = []): TreePackage[] {
  const found = new Map<string, TreePackage>();
  const app = readPackage(root);

  if (app === undefined) {
    return [];
  }

  /** A package at a directory, and then what it names. */
  const enter = (dir: string): TreePackage | undefined => {
    const read = readPackage(dir);

    if (read === undefined) {
      return undefined;
    }

    const known = found.get(read.dir);

    if (known !== undefined) {
      return known;
    }

    // registered before its own dependencies are read, which is what stops a cycle
    const optional = new Map<string, TreePackage | undefined>();
    const one: TreePackage = {
      dir: read.dir,
      fields: read.fields,
      main: read.main,
      name: read.name,
      optional,
      version: read.version,
    };
    found.set(read.dir, one);

    for (const name of read.required) {
      const at = installedAt(read.dir, name);
      if (at !== undefined) {
        enter(at);
      }
    }

    for (const name of read.optionalNames) {
      const at = installedAt(read.dir, name);
      optional.set(name, at === undefined ? undefined : enter(at));
    }

    return one;
  };

  for (const name of [...app.required, ...app.optionalNames]) {
    const at = installedAt(app.dir, name);
    if (at !== undefined) {
      enter(at);
    }
  }

  for (const dir of also) {
    enter(dir);
  }

  return [...found.values()];
}

/**
 * The `.node` files in a package's own directory, which is everything under it but a nested
 * `node_modules`.
 *
 * A linked folder is followed, wherever it goes, because the package's own loader follows it
 * (SIG-1483). A file is named by the path through the link, which is the one that loader asks for.
 * A link back to a folder the walk is inside, or to one that holds the package, is a loop.
 */
function nodeFilesIn(dir: string): string[] {
  const files: string[] = [];
  const root = realpathOf(dir);
  // the real folders on the way down to the one being read
  const open = new Set<string>();

  const walk = (at: string, real: string): void => {
    let entries;
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      return;
    }

    open.add(real);

    for (const entry of entries) {
      const path = join(at, entry.name);
      let folder = entry.isDirectory();
      let target = join(real, entry.name);

      if (entry.isSymbolicLink()) {
        try {
          folder = statSync(path).isDirectory();
          target = realpathSync(path);
        } catch {
          // a link to nothing
          continue;
        }
      }

      if (!folder) {
        if (entry.name.endsWith('.node')) {
          files.push(path);
        }
        continue;
      }

      // what is below a `node_modules` is a package of its own, and is read if it is in the tree
      const skipped = [entry.name, basename(target)].includes('node_modules');
      const loop = open.has(target) || root.startsWith(join(target, sep));

      if (!skipped && entry.name !== '.git' && !loop) {
        walk(path, target);
      }
    }

    open.delete(real);
  };

  walk(dir, root);

  return files.sort();
}

/**
 * Whether a `.node` file's own header allows it on a target: the platform, the architecture and the
 * libc it says, where it says them. A header that says nothing is not held against a file.
 *
 * @param kind - What the header says.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary.
 * @returns Whether the file can load there.
 */
function headerFits(
  kind: Pick<Addon, 'arches' | 'libc' | 'platform'>,
  target: Target,
  libc: Libc | undefined
): boolean {
  return (
    kind.platform === undefined ||
    !kind.arches.length ||
    (kind.platform === target.platform &&
      kind.arches.includes(target.arch) &&
      (libc === undefined || kind.libc === undefined || kind.libc === libc))
  );
}

/**
 * Every `.node` file a binary for a target carries, from the packages in the tree that are for it.
 *
 * A file is held to the target again by its own header, as `assertAddonsFit()` reads it: a package
 * that ships every platform's build in one directory and says nothing in its manifest (`prebuilds/`
 * of a prebuildify package) would otherwise be carried whole, and only the target's is of any use.
 * A header that says nothing is not held against a file.
 *
 * @param tree - The dependency tree.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary.
 * @returns The files, sorted by package and path.
 */
export function addonsFor(
  tree: readonly TreePackage[],
  target: Target,
  libc: Libc | undefined
): PackageAddon[] {
  const addons: PackageAddon[] = [];

  for (const one of tree) {
    if (!packageFits(one.fields, target, libc)) {
      continue;
    }

    for (const file of nodeFilesIn(one.dir)) {
      const kind = binaryKind(new Uint8Array(readFileSync(file)));
      const path = relative(one.dir, file).split(sep).join('/');

      if (!headerFits(kind, target, libc)) {
        continue;
      }

      addons.push({
        file,
        main: one.main !== undefined && join(one.dir, one.main) === file,
        package: one.name,
        path,
        version: one.version,
      });
    }
  }

  return addons.sort((a, b) =>
    a.package === b.package ? (a.path < b.path ? -1 : 1) : a.package < b.package ? -1 : 1
  );
}

/**
 * A package name that says it is for a platform, as napi-rs names one:
 * `<name>-<platform>-<arch>[-<libc>]`, or `@<scope>/<platform>-<arch>[-<libc>]` as libsql and
 * esbuild do. The architecture is one a package is published for, so `foo-linux-utils` is not one.
 */
const PLATFORM_NAMED =
  /(?:^|[-/])(?:darwin|linux|win32|windows|freebsd|openbsd|netbsd|android|openharmony|sunos|aix)-(?:x64|x86|ia32|arm64|arm|riscv64|riscv64gc|ppc64|ppc64le|powerpc64le|s390x|loong64|mips|mipsel|mips64el|universal|wasm32)(?:-[a-z0-9]+)?$/;

/**
 * The platform and architecture a package name says it is for, when it follows napi-rs's naming:
 * `<package>-<platform>-<arch>[-<libc or abi>]`.
 *
 * Only used to name the package a refusal is about, so a guess that is wrong costs a sentence and
 * never a build.
 */
function namedFor(scoped: string, target: Target, libc: Libc | undefined): boolean {
  // a scope's `/` is a boundary like the `-` between the other parts
  const name = scoped.replace('/', '-');
  const platform = target.platform === 'windows' ? 'win32' : target.platform;
  const abi = libc === 'musl' ? 'musl' : target.platform === 'windows' ? 'msvc' : 'gnu';
  const tail = name.split('-').slice(-3).join('-');
  const pair = `${platform}-${target.arch}`;

  return tail === `${pair}-${abi}` || name.endsWith(`-${pair}`) || tail.endsWith(`-${pair}-${abi}`);
}

/**
 * What to tell a user who is packaging for a platform whose package is not installed.
 *
 * A package manager installs the optional dependencies for the machine it runs on and skips the rest,
 * so packaging for another platform finds none unless it was asked to install them -- and nothing is
 * downloaded here, for the reason a runtime is verified before it is embedded.
 */
function installAdvice(target: Target, libc: Libc | undefined): string {
  const os = OS[target.platform];
  const abi = libc ?? 'glibc';

  return `A package manager installs the optional dependencies for the machine it runs on and skips the rest, so ask it for ${target.platform}-${target.arch}'s and run this again: pnpm with \`supportedArchitectures: { os: ["${os}"], cpu: ["${target.arch}"]${target.platform === 'linux' ? `, libc: ["${abi}"]` : ''} }\` in pnpm-workspace.yaml, or npm with \`npm install --os=${os} --cpu=${target.arch}${target.platform === 'linux' ? ` --libc=${abi}` : ''}\`. It is not downloaded here.`;
}

/**
 * Refuses a target that a package picks its addon for by platform, and has none installed for.
 *
 * A package that names a platform package for each platform in `optionalDependencies` -- napi-rs's
 * layout, and that of a package that resolves its platform package by a name it builds at run time -- loads the one for the machine it runs on. When **none
 * that is installed is for the target** -- some are for other platforms, or none is installed at all,
 * as after an install that skipped the optional dependencies -- the binary would not carry an addon
 * for the platform it is built for and die the first time it is used there, with the build having
 * reported success. A platform package that is not installed is known by its name alone. The package is named, with the one the target needs when its name says.
 *
 * Only a package whose code is in the bundle is asked: one that is in `dependencies` and was never
 * imported has nobody to load its addon. A package with **one** platform package among its optional
 * dependencies, installed for another platform, is not a picker but a package that may be absent
 * (`fsevents` under `chokidar`), and is a note rather than a refusal -- whatever else it lists.
 *
 * @param tree - The dependency tree.
 * @param inlined - The directory of every package the bundle took code from.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary.
 * @returns The notes to print, one to a package.
 * @throws A `CLIError` naming the package, the target and what to install.
 */
export function assertPlatformPackages(
  tree: readonly TreePackage[],
  inlined: ReadonlySet<string>,
  target: Target,
  libc: Libc | undefined
): string[] {
  const notes: string[] = [];
  const where = `${target.platform}-${target.arch}${libc ? ` (${libc})` : ''}`;

  for (const one of tree) {
    if (!inlined.has(one.dir) || one.optional.size === 0) {
      continue;
    }

    // the optional dependencies that are for a platform: one that is installed says so in its
    // manifest, and one that is not can only say so by its name
    const platform = [...one.optional].filter(([name, installed]) =>
      installed === undefined
        ? PLATFORM_NAMED.test(name)
        : installed.fields.os !== undefined ||
          installed.fields.cpu !== undefined ||
          PLATFORM_NAMED.test(name)
    );
    const present = platform.filter(([, installed]) => installed !== undefined);

    if (
      !platform.length ||
      present.some(([, installed]) => packageFits(installed!.fields, target, libc))
    ) {
      continue;
    }

    const has = present.map(([name]) => escapeControls(name)).join(', ');
    const missing = platform
      .filter(([name, installed]) => installed === undefined && namedFor(name, target, libc))
      .map(([name]) => escapeControls(name));

    // one platform package is a package that may be absent, not a choice between several
    if (platform.length === 1) {
      if (present.length) {
        notes.push(
          `${escapeControls(one.name)} lists ${has} as an optional dependency, and it is not for ${where}. The binary cannot load it there, so what imports the package must cope with its absence.`
        );
      }
      continue;
    }

    throw new CLIError(
      `Cannot package for ${where}: ${escapeControls(one.name)} loads a native addon for the platform it runs on, and ${
        present.length
          ? `none of its optional dependencies that are installed is for ${where} (installed: ${has})`
          : 'none of its platform packages is installed'
      }.${
        missing.length
          ? ` The one for ${target.platform}-${target.arch} is ${missing.join(' or ')}, and it is not installed.`
          : ` The one for ${target.platform}-${target.arch} is not among its optional dependencies that are installed.`
      }\n  ${installAdvice(target, libc)}`
    );
  }

  return notes;
}

/**
 * Says which packages have a `.node` file and carry none of them for a target.
 *
 * A package whose manifest fits the target but whose files are all for another platform -- a
 * `node-gyp` package built on the machine that packages, or `prebuilds/` with nothing for the
 * target -- is dropped by `addonsFor()` without a word, and the binary loads nothing from it there.
 * A package the manifest excludes is deliberate and is not mentioned. Only a package whose code is
 * in the bundle is asked, for the reason `assertPlatformPackages()` is.
 *
 * @param tree - The dependency tree.
 * @param inlined - The directory of every package the bundle took code from.
 * @param carried - What `addonsFor()` found for the target.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary.
 * @returns A note for each such package.
 */
export function uncarriedPackages(
  tree: readonly TreePackage[],
  inlined: ReadonlySet<string>,
  carried: readonly PackageAddon[],
  target: Target,
  libc: Libc | undefined
): string[] {
  const where = `${target.platform}-${target.arch}${libc ? ` (${libc})` : ''}`;
  const notes: string[] = [];

  for (const one of tree) {
    if (!inlined.has(one.dir) || !packageFits(one.fields, target, libc)) {
      continue;
    }

    const files = nodeFilesIn(one.dir);

    if (files.length && !carried.some((addon) => addon.package === one.name)) {
      const shown = files
        .slice(0, 3)
        .map((file) => escapeControls(relative(one.dir, file).split(sep).join('/')))
        .join(', ');

      notes.push(
        `${escapeControls(one.name)} holds a native addon, and none is for ${where}: ${shown}${files.length > 3 ? `, and ${files.length - 3} more` : ''}. The binary carries none of them, so a load of one there fails as it does on any machine that has no build for it.`
      );
    }
  }

  return notes;
}

/**
 * What an addon is, for a line that lists them.
 *
 * @param addon - The addon.
 * @returns `package/path`.
 */
export function addonLabel(addon: PackageAddon): string {
  return `${escapeControls(addon.package)}/${escapeControls(addon.path)}`;
}

/** One addon a binary carries, with what the run-time list needs of it. */
export interface Embed extends PackageAddon {
  /** What the single-executable asset is called, which is `addonKey()` of its name and hash. */
  readonly asset: string;
  readonly hash: string;
  readonly name: string;
  readonly size: number;
}

/**
 * Every addon the binary for one target carries: the tree's, and what the bundle reached that is
 * for the target.
 *
 * What the bundle reached is almost always in the tree already; it is added for the one that is not,
 * a package the bundler resolved through a path the manifest does not name. A reached addon whose
 * package says it is for another platform is **left out**, so the binary for each target carries
 * exactly its own and the module the bundle holds for the rest finds nothing to load.
 *
 * One file may be listed under more than one package and path, where a link gives it a second
 * (SIG-1483): each is what some loader asks for it by, and the binary holds the bytes once.
 *
 * @param discovered - What `addonsFor()` found for the target.
 * @param reached - What the bundle holds, as the plugin recorded it.
 * @param tree - The dependency tree, to read a reached addon's package against.
 * @param target - What is being packaged for.
 * @param libc - The libc of the target's binary.
 * @returns The addons, each package and path once, sorted by them.
 */
export function embedsFor(
  discovered: readonly PackageAddon[],
  reached: readonly Addon[],
  tree: readonly TreePackage[],
  target: Target,
  libc: Libc | undefined
): Embed[] {
  const files = new Map<string, PackageAddon>(discovered.map((addon) => [addon.file, addon]));

  for (const one of reached) {
    const file = realpathOf(one.file);
    const ownedBy = ownerDir(file, tree);
    const owner = tree.find((pkg) => pkg.dir === ownedBy);

    // held to the target as `addonsFor()` holds a file, by its package and by its own header: a
    // package that names no platform and ships every one's build would otherwise be carried whole
    if (
      files.has(file) ||
      (owner !== undefined && !packageFits(owner.fields, target, libc)) ||
      !headerFits(one, target, libc)
    ) {
      continue;
    }

    files.set(file, {
      file,
      main: false,
      package: one.package,
      path: one.path,
      // what the module made for the file asks for, which an owner outside the tree has too
      version: one.version,
    });
  }

  return [...files.values()]
    .map((addon) => {
      const bytes = readFileSync(addon.file);
      const hash = createHash('sha256').update(bytes).digest('hex');
      const name = addonName(addon.file);

      return { ...addon, asset: addonKey(name, hash), hash, name, size: bytes.byteLength };
    })
    .sort((a, b) =>
      a.package === b.package ? (a.path < b.path ? -1 : 1) : a.package < b.package ? -1 : 1
    );
}

/** The deepest package of the tree a file is under, which is the one that owns it. */
function ownerDir(file: string, tree: readonly TreePackage[]): string | undefined {
  return tree
    .filter((pkg) => file.startsWith(`${pkg.dir}${sep}`))
    .sort((a, b) => b.dir.length - a.dir.length)[0]?.dir;
}

/** A path with its symlinks resolved, or as it was when it cannot be. */
function realpathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * What a Node single executable is told to embed, and the list the binary reads at run time.
 *
 * @param embeds - What the binary carries.
 * @returns The `assets` of the SEA config -- each file under its key -- and the manifest, as JSON.
 */
export function nodeAssets(embeds: readonly Embed[]): {
  readonly assets: Record<string, string>;
  readonly manifest: string;
} {
  const manifest: AddonManifestEntry[] = embeds.map((one) => ({
    asset: one.asset,
    hash: one.hash,
    main: one.main || undefined,
    name: one.name,
    package: one.package,
    path: one.path,
    size: one.size,
    version: one.version,
  }));

  return {
    assets: Object.fromEntries(embeds.map((one) => [one.asset, one.file])),
    manifest: `${JSON.stringify(manifest, undefined, 2)}\n`,
  };
}

/**
 * The module a Bun binary runs before its bundle: it imports each addon as an embedded file, which
 * is what makes `bun build --compile` carry it, and registers the list for the hook to read.
 *
 * Per target, because which files a Bun binary embeds is exactly what it imports and a run of
 * several targets shares one bundle.
 *
 * @param embeds - What the binary carries.
 * @returns The module's source.
 */
export function bunPrelude(embeds: readonly Embed[]): string {
  const lines = [`import { readFileSync } from 'node:fs';`];

  embeds.forEach((one, index) => {
    lines.push(`import file${index} from ${JSON.stringify(one.file)} with { type: 'file' };`);
  });

  lines.push(
    `globalThis[Symbol.for(${JSON.stringify(ADDON_REGISTRY_KEY)})] = [`,
    ...embeds.map(
      (one, index) =>
        `  { hash: ${JSON.stringify(one.hash)}, ${one.main ? 'main: true, ' : ''}name: ${JSON.stringify(one.name)}, package: ${JSON.stringify(one.package)}, path: ${JSON.stringify(one.path)}, read: () => readFileSync(file${index}), size: ${one.size}, version: ${JSON.stringify(one.version)} },`
    ),
    `];`
  );

  return `${lines.join('\n')}\n`;
}

/**
 * The addons of the packages `build.addons` lists, for `sigil build` to copy beside its output and
 * its app's loader hook to answer with (SIG-1261).
 *
 * A listed name is a package the app depends on, and its **installed tree** is what is carried:
 * the package and whatever it depends on, optional dependencies included, which is how a loader's
 * platform package -- never imported, so never in the graph -- is reached. A name matches the
 * package's own, or the directory the app installed it under, which differ for an alias. Only what
 * is for the machine doing the build is carried (`addonsFor()`, held to the host's platform,
 * architecture and C library), because `sigil build` is not tied to a target and its output runs
 * where it was built.
 *
 * @param root - The app's root.
 * @param listed - `build.addons`.
 * @returns The files, and the listed names whose own tree carries at least one of them.
 */
export function carriedAddons(
  root: string,
  listed: readonly string[]
): { readonly addons: PackageAddon[]; readonly matched: string[] } {
  const wanted = new Set(listed);
  const roots = new Map<string, string>();
  const matched = new Set<string>();

  for (const one of dependencyTree(root)) {
    if (wanted.has(one.name)) {
      roots.set(one.dir, one.name);
    }
  }

  // by the name the app installed it under, which is not the package's own for an alias
  for (const name of listed) {
    const at = installedAt(root, name);
    const read = at === undefined ? undefined : readPackage(at);

    if (read !== undefined) {
      roots.set(read.dir, name);
    }
  }

  const tree = new Map<string, TreePackage>();
  const trees = new Map<string, TreePackage[]>();
  for (const [dir, name] of roots) {
    const own = dependencyTree(dir, [dir]);
    trees.set(name, [...(trees.get(name) ?? []), ...own]);
    for (const one of own) {
      tree.set(one.dir, one);
    }
  }

  try {
    const target = hostTarget();
    const libc = targetLibc(target);

    // a listed name is matched when its own tree carries something, which is what keeps a package
    // that carries nothing warned about when another listed package carries a file
    for (const [name, own] of trees) {
      if (addonsFor(own, target, libc).length > 0) {
        matched.add(name);
      }
    }

    return { addons: addonsFor([...tree.values()], target, libc), matched: [...matched] };
  } catch {
    // a host this toolchain cannot name has no target to hold a file to: nothing is carried that
    // the graph did not reach, which is what a build did before this
    return { addons: [], matched: [] };
  }
}

/**
 * What a built app's inlined packages look for at run time that the bundle cannot be shown
 * (SIG-1261): every name they declare in `dependencies` or `optionalDependencies` that the bundle
 * did not inline.
 *
 * Read from the manifests of the packages the bundle took code from and nothing else -- not from
 * the source, which a name built at run time is not in, and not from a `.node` file's presence. A
 * name that **was** inlined is answered by the bundle and is left out, and so is one the app leaves
 * as an import by `external`, which resolves from the output as it always did. Every other name is
 * in, installed or not: a platform package that is not installed here is the one that is where the
 * app is run on another machine.
 *
 * @param directories - The packages the bundle inlined, by directory (`inlinedDirectories()`).
 * @param external - The names the build leaves as imports.
 * @returns For each name the packages that declare it, and for each of those packages the packages
 *   that declare it in turn, which is how it is found when the app does not depend on it directly.
 */
export function runtimeNeeds(
  directories: readonly string[],
  external: readonly string[] = []
): {
  readonly needs: Record<string, string[]>;
  readonly via: Record<string, string[]>;
} {
  const packages = directories.flatMap((dir) => {
    const read = readPackage(dir);
    return read === undefined
      ? []
      : [{ declared: [...read.required, ...read.optionalNames], name: read.name }];
  });
  const inlined = new Set(packages.map((one) => one.name));
  const left = (name: string): boolean =>
    external.some((one) => name === one || name.startsWith(`${one}/`));
  const needs = new Map<string, Set<string>>();
  const declaring = new Map<string, Set<string>>();

  for (const one of packages) {
    for (const name of one.declared) {
      if (!inlined.has(name) && !left(name)) {
        needs.set(name, (needs.get(name) ?? new Set()).add(one.name));
      }

      declaring.set(name, (declaring.get(name) ?? new Set()).add(one.name));
    }
  }

  // read back as plain objects, which a map's keys cannot be confused with a prototype's
  const listed = (map: ReadonlyMap<string, ReadonlySet<string>>): Record<string, string[]> =>
    Object.fromEntries(
      [...map]
        .sort(([one], [other]) => byCodeUnit(one, other))
        .map(([name, set]) => [name, [...set].sort(byCodeUnit)])
    );

  // for each package a name is looked for through, who declares it, and then who declares those:
  // the chain up to something the app depends on directly, which is where a package is found from
  const through = new Map<string, ReadonlySet<string>>();
  const queue = [...new Set([...needs.values()].flatMap((set) => [...set]))];

  for (const name of queue) {
    const above = declaring.get(name);

    if (above !== undefined && !through.has(name)) {
      through.set(name, above);
      queue.push(...above);
    }
  }

  return { needs: listed(needs), via: listed(through) };
}
