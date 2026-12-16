/**
 * Native addons in a packaged binary (SIG-1246).
 *
 * A bundler cannot inline a `.node` file, so a package that loads one was left to the app to ship
 * beside its `node_modules`. `sigil package` makes a binary of it instead: the bundle holds a
 * module for each `.node` file the graph reaches, that module hands the file's bytes to
 * `loadAddon()` in `@ttylabs/sigil/internal/addon`, and the bytes travel in the binary -- as a
 * single-executable asset under Node, as a file embedded by `bun build --compile` under Bun. What
 * happens at run time is that helper's, and is recorded beside it.
 *
 * This file is the build's half: the plugin that makes those modules, a reader for what platform a
 * `.node` file is for, and the two checks that follow from knowing what the bundle holds -- an
 * addon for another platform than the target (a refusal, but for a package its importers list as
 * optional, which is a warning), and a `.node` file in an inlined package that nothing in the bundle
 * reaches by a path the build can see (a warning: the package may have a fallback).
 */

import type { Runtime, Target } from './compile.ts';
import { displayPath } from './diagnostic.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'rolldown';

/** The subpath of `@ttylabs/sigil` the generated modules import. */
const HELPER = '@ttylabs/sigil/internal/addon';

/** The directory, inside the bundle's output, that an addon is written to for Bun. */
const ADDON_DIR = 'addons';

/** What the bundle holds of one `.node` file. */
export interface Addon {
  /** The architectures the file is for, as `process.arch` and `Target` spell them. Empty when it is unknown. */
  readonly arches: readonly string[];
  /**
   * The modules, in other packages, that import the package that loads it. Known once the bundle is
   * generated, and empty when nothing says.
   */
  readonly dependents: readonly string[];
  /** The file, as the bundler resolved it. */
  readonly file: string;
  /** The SHA-256 of its bytes, as hex. */
  readonly hash: string;
  /** The modules that load it. Known once the bundle is generated. */
  readonly importers: readonly string[];
  /** What the cached file is called, without the hash and the extension. */
  readonly name: string;
  /** The platform the file is for, or `undefined` when its format says none the toolchain knows. */
  readonly platform: Target['platform'] | undefined;
  /** How many bytes it is. */
  readonly size: number;
  /**
   * What it is stored as: the single-executable asset's name under Node, and the file's name
   * inside the bundle's output under Bun.
   */
  readonly key: string;
}

/** What a binary's header says it is for. */
export interface BinaryKind {
  /** Every architecture in it, a universal Mach-O having two. */
  readonly arches: readonly string[];
  /** The operating system, when it is one a target can name. */
  readonly platform: Target['platform'] | undefined;
}

/**
 * What a `.node` file is for, read from the header of its format.
 *
 * Only the header, and only what a `Target` can say: ELF is Linux, Mach-O is macOS and PE is
 * Windows, and the architecture is the machine field of each. A format this does not know is
 * `undefined` on both counts, which is "cannot tell" and never a refusal. The libc a Linux file was
 * linked against is not in a header in any way worth reading, so a musl file for a glibc target is
 * not caught here and is the one thing that is only found by running it.
 *
 * @param bytes - The file.
 * @returns What it is for.
 */
export function binaryKind(bytes: Uint8Array): BinaryKind {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const unknown: BinaryKind = { arches: [], platform: undefined };

  if (bytes.byteLength < 64) {
    return unknown;
  }

  // ELF: the machine is a half word at 18, in the byte order the file says it is written in
  if (view.getUint32(0, false) === 0x7f454c46) {
    const little = bytes[5] !== 2;
    const machine = view.getUint16(18, little);
    const arch = machine === 0x3e ? 'x64' : machine === 0xb7 ? 'arm64' : `elf-${machine}`;

    // 0 is System V and 3 is GNU, which is every Linux file; anything else is another system's
    return {
      arches: [arch],
      platform: bytes[7] === 0 || bytes[7] === 3 ? 'linux' : undefined,
    };
  }

  // Mach-O, thin: the magic is the same four bytes in either order, and the cpu type follows
  const magic = view.getUint32(0, true);
  if (magic === 0xfeedfacf || magic === 0xfeedface) {
    return { arches: [machOArch(view.getUint32(4, true))], platform: 'darwin' };
  }
  if (magic === 0xcffaedfe || magic === 0xcefaedfe) {
    return { arches: [machOArch(view.getUint32(4, false))], platform: 'darwin' };
  }

  // Mach-O, universal: a big-endian table of the thin files, 20 bytes each
  if (view.getUint32(0, false) === 0xcafebabe || view.getUint32(0, false) === 0xcafebabf) {
    const wide = view.getUint32(0, false) === 0xcafebabf;
    const count = view.getUint32(4, false);
    const entry = wide ? 32 : 20;
    const arches: string[] = [];

    for (let index = 0; index < count && 8 + (index + 1) * entry <= bytes.byteLength; index++) {
      arches.push(machOArch(view.getUint32(8 + index * entry, false)));
    }

    return { arches, platform: arches.length ? 'darwin' : undefined };
  }

  // PE: `MZ`, the offset of the header at 60, and the machine a half word after its signature
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
    const header = view.getUint32(60, true);

    if (header + 6 <= bytes.byteLength && view.getUint32(header, false) === 0x50450000) {
      const machine = view.getUint16(header + 4, true);
      const arch = machine === 0x8664 ? 'x64' : machine === 0xaa64 ? 'arm64' : `pe-${machine}`;

      return { arches: [arch], platform: 'windows' };
    }
  }

  return unknown;
}

/** A Mach-O cpu type as a `Target` spells it. */
function machOArch(type: number): string {
  return type === 0x0100000c ? 'arm64' : type === 0x01000007 ? 'x64' : `macho-${type}`;
}

/**
 * What an addon's cached file is called, from the name of the `.node` file.
 *
 * Reduced to what no file system reads as anything but a name: the file is the build's own
 * spelling of a path an app's dependency chose, and it ends up in a path of the user's.
 *
 * @param file - The `.node` file.
 * @returns A name of letters, digits, dots, dashes and underscores.
 */
export function addonName(file: string): string {
  const name = basename(file, '.node')
    .replace(/[^\w.-]/g, '_')
    .replace(/^\.+/, '');

  return name === '' ? 'addon' : name.slice(0, 64);
}

/** What the plugin needs to know. */
export interface AddonPluginOptions {
  /** The module the bundle starts at, which is where the helper is looked for from. */
  readonly input: string;
  /** Which runtime the bytes travel by. */
  readonly runtime: Runtime;
}

/**
 * The plugin that turns each `.node` file the graph reaches into a module that loads it.
 *
 * `load` rather than `transform`, because a `.node` file has no source to transform: rolldown asks
 * for it and cannot read it, which is the `UNLOADABLE_DEPENDENCY` an app got before. The module it
 * answers with exports **as `module.exports`**, which is how an ES module says what `require()` of
 * it gives -- the packages that load an addon do it from CommonJS, and want the addon and not a
 * namespace around it.
 *
 * Under Node the bytes are `node:sea`'s asset, named by `key`, which `sigil package` puts in the
 * single-executable config. Under Bun the file is emitted into the bundle's output and imported
 * with `type: 'file'`, which is what makes `bun build --compile` embed it -- and read back with
 * `readFileSync()`, so that the same helper decides where it goes and whether it is whole. Bun
 * would extract an addon it saw through a plain `require()` to the temporary directory by itself,
 * which was measured and is not used: it checks nothing but the size, and a `noexec` temporary
 * directory refuses it.
 *
 * @param options - Where to start, and which runtime.
 * @returns The plugin, and a function that answers what it found -- in the order it was loaded,
 *   with each addon's importers once the bundle has been generated.
 */
export function addonPlugin(options: AddonPluginOptions): {
  readonly addons: () => readonly Addon[];
  readonly plugin: Plugin;
} {
  const { input, runtime } = options;
  const loaded = new Map<string, Addon>();

  const plugin: Plugin = {
    name: 'sigil:addons',

    /**
     * Leaves the embedded file as an import, for Bun to see: relative to the output, and named by
     * the `addons/` directory the file is emitted to.
     *
     * Only the one import the module generated for an addon makes, from that module and for that
     * file. A filter on the specifier alone took `./addons/` from **any** importer, and an app with
     * a `src/addons/` directory of its own -- no native addon anywhere -- was packaged with the
     * import left unresolved: a Node binary that died at start, and a Bun compile that refused.
     * Node needs none of it, since the bytes are an asset and nothing is imported.
     */
    resolveId:
      runtime === 'bun'
        ? {
            filter: { id: new RegExp(`^\\./${ADDON_DIR}/.+\\.node$`) },
            handler(source: string, importer: string | undefined) {
              const own = importer === undefined ? undefined : loaded.get(importer);

              return own && source === `./${own.key}` ? { external: true, id: source } : null;
            },
          }
        : undefined,

    load: {
      filter: { id: /\.node$/ },
      async handler(id: string) {
        const bytes = readFileSync(id);
        const hash = createHash('sha256').update(bytes).digest('hex');
        const name = addonName(id);
        const kind = binaryKind(bytes);
        const key = `${ADDON_DIR}/${name}-${hash.slice(0, 16)}.node`;

        const helper = await this.resolve(HELPER, input);
        if (!helper) {
          this.error(
            `Cannot embed the native addon ${escapeControls(id)}: the app's @ttylabs/sigil has no ${HELPER}, which a packaged binary loads it with. Install the @ttylabs/sigil version @ttylabs/cli was built with.`
          );
        }

        loaded.set(id, {
          arches: kind.arches,
          file: id,
          hash,
          dependents: [],
          importers: [],
          key,
          name,
          platform: kind.platform,
          size: bytes.byteLength,
        });

        const args = `${JSON.stringify(name)}, ${JSON.stringify(hash)}, ${bytes.byteLength}`;
        const helperImport = `import { loadAddon } from ${JSON.stringify(helper.id)};`;

        if (runtime === 'node') {
          return {
            code: [
              helperImport,
              `import { getRawAsset } from 'node:sea';`,
              `const addon = loadAddon(${args}, () => getRawAsset(${JSON.stringify(key)}));`,
              `export { addon as 'module.exports' };`,
            ].join('\n'),
            moduleType: 'js',
          };
        }

        this.emitFile({ fileName: key, source: bytes, type: 'asset' });

        return {
          code: [
            helperImport,
            `import { readFileSync } from 'node:fs';`,
            `import file from ${JSON.stringify(`./${key}`)} with { type: 'file' };`,
            `const addon = loadAddon(${args}, () => readFileSync(file));`,
            `export { addon as 'module.exports' };`,
          ].join('\n'),
          moduleType: 'js',
        };
      },
    },

    /** Who loads each one, which is only known once the graph is. */
    generateBundle() {
      for (const [id, addon] of loaded) {
        const importersOf = (module: string): string[] => {
          const info = this.getModuleInfo(module);
          return [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
        };
        const importers = importersOf(id);

        loaded.set(id, {
          ...addon,
          dependents: dependentsOf(importers, importersOf),
          importers,
        });
      }
    },
  };

  return { addons: () => [...loaded.values()], plugin };
}

/**
 * Refuses a target that no addon a loader reaches is for, and warns about an optional package.
 *
 * What a bundle holds is what is installed on the machine that built it, which is the host's, so
 * a target that is not the host's has its own addon only when somebody installed it -- and it is
 * not downloaded here, for the reason a runtime is never fetched unchecked. The addons are asked
 * **per loader**: a package that picks its addon by platform needs one that fits, and one that fits
 * another package's is no answer for it. An addon whose header says nothing the toolchain can read
 * is not counted for or against.
 *
 * A target none of the installed addons is for is refused, with **one** exception: a package its
 * dependents list in `optionalDependencies`. That is `fsevents` under chokidar, which is macOS-only
 * and has no build for another platform to install, so the package manager itself says it may be
 * absent and the dependent copes with that -- a warning that the addon is not for the target, and
 * the dependent's own fallback is what runs. The answer is the manifests', and not a guess from
 * the shape of the loader: a plain node-gyp package that loads one addon by one literal,
 * unguarded `require()` (`keytar`) is a single-addon loader too, and its binary dies at the first
 * require on a target the addon is not for. The refusal's own advice -- install the addon for that
 * platform -- is for a loader that picks by platform (a napi-rs one), and is not the whole of what
 * can be done for one that does not, which is to package on a machine of the target's kind.
 *
 * @param addons - What the bundle holds.
 * @param targets - What it is being packaged for.
 * @returns The warnings, one to a loader and target.
 * @throws A `CLIError` naming the target, the loader and the addons it has.
 */
export function assertAddonsFit(addons: readonly Addon[], targets: readonly Target[]): string[] {
  const warnings: string[] = [];
  const loaders = new Map<string, Addon[]>();

  for (const addon of addons) {
    for (const importer of addon.importers.length ? addon.importers : [addon.file]) {
      loaders.set(importer, [...(loaders.get(importer) ?? []), addon]);
    }
  }

  for (const [loader, group] of loaders) {
    const known = group.filter((addon) => addon.platform !== undefined && addon.arches.length);

    if (!known.length) {
      continue;
    }

    for (const target of targets) {
      if (known.some((addon) => fits(addon, target))) {
        continue;
      }

      const has = known
        .map((addon) => `${escapeControls(basename(addon.file))} (${describe(addon)})`)
        .join(', ');

      if (isOptional(loader, group)) {
        warnings.push(
          `${escapeControls(ownerOf(loader))} is an optional dependency and its native addon is for another platform than ${target.platform}-${target.arch}: the bundle has ${has}. It cannot load on that target, so on it what imports the package must cope with its absence.`
        );
        continue;
      }

      throw new CLIError(
        `Cannot package for ${target.platform}-${target.arch}: the native addon ${escapeControls(ownerOf(loader))} loads is for another platform. The bundle has ${has}.\n  A binary carries the addons installed on the machine that packages it, and an addon for ${target.platform}-${target.arch} is not one of them. Install it too -- the package's other platforms are optional dependencies, and a package manager installs only this machine's unless it is told otherwise -- or package on a ${target.platform}-${target.arch} machine. It is not downloaded.`
      );
    }
  }

  return warnings;
}

/**
 * Whether every package that imports a loader's package lists it in `optionalDependencies`.
 *
 * Read from the manifests the bundle's own packages carry: the importing modules are the ones the
 * plugin recorded as `dependents`, and the loader's package is named by its own manifest. It has to
 * be the dependent's **only** optional dependency: a package that picks by platform lists its
 * platform packages there, several of them, and a platform package with a JavaScript wrapper
 * would otherwise read as optional when the one for the target is what is missing. No dependent
 * known, or one that does not list it alone, is not optional -- so what cannot be told is
 * refused, which is the safe side of a guess about a binary that cannot work.
 */
function isOptional(loader: string, group: readonly Addon[]): boolean {
  const name = nameOf(packageDirOf(loader));
  const dependents = new Set(group.flatMap((addon) => addon.dependents));

  if (!dependents.size) {
    return false;
  }

  for (const dependent of dependents) {
    try {
      const { optionalDependencies } = JSON.parse(
        readFileSync(join(packageDirOf(dependent), 'package.json'), 'utf-8')
      ) as { optionalDependencies?: Record<string, unknown> };

      const names = Object.keys(optionalDependencies ?? {});

      if (names.length !== 1 || names[0] !== name) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * The directory of the nearest manifest that names a package, at or above a module, or the
 * module's own directory. A `{ "type": "module" }` in a `dist/` is not a package.
 */
function packageDirOf(file: string): string {
  for (let at = dirname(file); ; at = dirname(at)) {
    if (manifestName(at) !== undefined) {
      return at;
    }

    if (dirname(at) === at) {
      return dirname(file);
    }
  }
}

/**
 * The modules in other packages that import a loader's package: its importers, and what imports
 * each of those while they are in the same package as the loader (an `index.js` in front of a
 * `binding.js` is one package).
 */
function dependentsOf(
  importers: readonly string[],
  importersOf: (module: string) => readonly string[]
): string[] {
  const found = new Set<string>();
  const seen = new Set<string>();
  const pending = [...importers];
  const own = new Set(importers.map(packageDirOf));

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next)) {
      continue;
    }
    seen.add(next);

    if (own.has(packageDirOf(next))) {
      pending.push(...importersOf(next));
    } else {
      found.add(next);
    }
  }

  return [...found];
}

/** Whether an addon is for a target. */
function fits(addon: Addon, target: Target): boolean {
  return addon.platform === target.platform && addon.arches.includes(target.arch);
}

/** What an addon is for, as a target spells it. */
function describe(addon: Addon): string {
  return `${addon.platform ?? 'unknown'}-${addon.arches.join('+')}`;
}

/**
 * The package a module is in, for a message: the name in the nearest manifest above it that has
 * one, and the module's own path when there is none.
 */
function ownerOf(file: string): string {
  for (let at = dirname(file); ; at = dirname(at)) {
    try {
      const { name } = JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8')) as {
        name?: unknown;
      };
      if (typeof name === 'string' && name) {
        return name;
      }
    } catch {
      // no manifest here, or none that reads: the next directory up
    }

    if (dirname(at) === at) {
      return displayPath(file);
    }
  }
}

/** The SHA-256 of a file as hex, or `undefined` when it cannot be read. */
function sha256(file: string): string | undefined {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return undefined;
  }
}

/** What a package calls itself, or its directory when its manifest does not say. */
function nameOf(directory: string): string {
  return manifestName(directory) ?? basename(directory);
}

/** The `name` in a directory's `package.json`, or `undefined` when there is none that reads. */
function manifestName(directory: string): string | undefined {
  try {
    const { name } = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf-8')) as {
      name?: unknown;
    };
    return typeof name === 'string' && name ? name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The `.node` files that sit in the packages the bundle inlined and that the bundle does not carry.
 *
 * A package that loads its addon by a path the bundler cannot follow -- `bindings`, `node-gyp-build`,
 * a `require()` of a computed name -- inlines its JavaScript and loses its addon, and the binary
 * fails the first time the addon is used. The file is still in the package, so a `.node` file in
 * an inlined package that the graph never reached is that: there is nothing the toolchain could
 * embed, because it could not see what is loaded. Only the packages the bundle took code from are
 * read, and not what is installed below them.
 *
 * Two things are not a loader the bundle failed to follow, and are left alone: a file whose bytes
 * are an addon the bundle carries (node-gyp leaves a second copy under `obj.target/`), and any file
 * in a package that has an addon carried -- that package loads by a literal path, so another
 * `.node` in it is another platform's build or a fixture. The file's name is not a test of either.
 *
 * @param directories - The root of each package the bundle inlined.
 * @param carried - The addons the bundle holds, as the bundler resolved them.
 * @returns The files, sorted, each with the package it is in and that package's directory.
 */
export function strayAddons(
  directories: Iterable<string>,
  carried: readonly Addon[]
): { directory: string; file: string; name: string }[] {
  const held = new Set(carried.map((addon) => resolve(addon.file)));
  const hashes = new Set(carried.map((addon) => addon.hash));
  const stray: { directory: string; file: string; name: string }[] = [];

  const walk = (directory: string, root: string): void => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const path = join(directory, entry.name);

      if (entry.isDirectory()) {
        // what is installed below a package is a package of its own, and is read if it was inlined
        if (entry.name !== 'node_modules' && entry.name !== '.git') {
          walk(path, root);
        }
      } else if (
        entry.name.endsWith('.node') &&
        !held.has(resolve(path)) &&
        !hashes.has(sha256(path) ?? '')
      ) {
        stray.push({ directory: root, file: path, name: nameOf(root) });
      }
    }
  };

  for (const directory of directories) {
    // a package that loads one addon by a literal path has shown how it loads: a second file in it
    // is node-gyp's copy under `obj.target/`, another platform's build, or a fixture -- not a
    // loader the bundle failed to follow
    const prefix = `${resolve(directory)}${sep}`;

    // owned by this package, and not by one installed below it: what is under a `node_modules` is a
    // package of its own, as the walk below treats it
    if (
      [...held].some(
        (file) =>
          file.startsWith(prefix) && !file.slice(prefix.length).split(sep).includes('node_modules')
      )
    ) {
      continue;
    }

    walk(directory, directory);
  }

  return stray.sort((one, other) => (one.file < other.file ? -1 : one.file > other.file ? 1 : 0));
}
