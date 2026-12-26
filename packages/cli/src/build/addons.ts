/**
 * Native addons in a packaged binary (SIG-1246).
 *
 * A bundler cannot inline a `.node` file, so a package that loads one was left to the app to ship
 * beside its `node_modules`. `sigil package` makes a binary of it instead: the bundle holds a
 * module for each `.node` file the graph reaches, that module asks `requireAddon()` in
 * `@ttylabs/sigil/internal/addon` for the file by package and path, and the bytes travel in the
 * binary -- as single-executable assets under Node, as files a per-target prelude imports under Bun
 * (`native-packages.ts` decides which, from the dependency tree). What happens at run time is that
 * helper's, and is recorded beside it. A `.node` the bundle cannot see is answered by the hook the
 * same helper installs (SIG-1258).
 *
 * This file is the build's half: the plugin that makes those modules, a reader for what platform a
 * `.node` file is for, and the two checks that follow from knowing what the bundle holds -- an
 * addon for another platform than the target (a refusal, but for a package its importers list as
 * optional, which is a warning), and a `.node` file in an inlined package that nothing in the bundle
 * reaches by a path the build can see (a warning: the package may have a fallback).
 *
 * `sigil build` has the other answer to the same `.node` file (SIG-1249), at the end of this file:
 * there is no binary to carry it in, so the packages the app lists in `build.addons` have their
 * addons copied beside the output, and every other package that reaches one is left as an import.
 * A package that finds its addon at run time reaches none, so the built app also installs the loader
 * hook (SIG-1261), made by the same plugin.
 */

import { isHostTarget, type Runtime, type Target } from './compile.ts';
import { displayPath } from './diagnostic.ts';
import { CLIError } from '@ttylabs/sigil';
import { escapeControls } from '@ttylabs/sigil/error-handler';
import { ADDON_REQUIRE_PRELUDE } from '@ttylabs/sigil/internal/addon';
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Plugin, TransformPluginContext } from 'rolldown';

/** The subpath of `@ttylabs/sigil` the generated modules import. */
const HELPER = '@ttylabs/sigil/internal/addon';

/** The directory, inside the bundle's output, that an addon is written to for Bun. */
const ADDON_DIR = 'addons';

/**
 * What a `.node` file is stored as inside a bundle's output: `addons/<name>-<hash16>.node`.
 *
 * Named by the file's content, so two packages that both ship an `index.node` do not meet and two
 * versions of one never do either. A binary's helper names its cache file the same way, and a
 * build's directory is named the same way for the one reason that fits it: it is a name, and it
 * needs to be unique. Neither is a check (SIG-1249).
 *
 * @param name - What `addonName()` made of the file.
 * @param hash - The SHA-256 of its bytes, as hex.
 * @returns The path, relative to the output.
 */
export function addonKey(name: string, hash: string): string {
  return `${ADDON_DIR}/${name}-${hash.slice(0, 16)}.node`;
}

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
  /** The C library an ELF file was linked against, when it says one and only one (SIG-1250). */
  readonly libc?: Libc | undefined;
  /** The modules that load it. Known once the bundle is generated. */
  readonly importers: readonly string[];
  /** What the cached file is called, without the hash and the extension. */
  readonly name: string;
  /** The package the file is in, by the name its manifest gives (SIG-1258). */
  readonly package: string;
  /** Where it is in that package, with `/` for a separator. */
  readonly path: string;
  /** The platform the file is for, or `undefined` when its format says none the toolchain knows. */
  readonly platform: Target['platform'] | undefined;
  /** How many bytes it is. */
  readonly size: number;
  /** What it is stored as, which is `addonKey()` of its name and hash. */
  readonly key: string;
  /**
   * The version of that package, which is what the module made for the file asks for: a binary
   * records it as this, whether or not the package is in the app's dependency tree.
   */
  readonly version: string;
}

/** The C library a Linux binary is linked against, or the one a target's runtime carries. */
export type Libc = 'glibc' | 'musl';

/** What a binary's header says it is for. */
export interface BinaryKind {
  /** Every architecture in it, a universal Mach-O having two. */
  readonly arches: readonly string[];
  /**
   * The C library an ELF file was linked against, when the file says one and says only one.
   * `undefined` is "cannot tell" -- statically linked, no libc dependency, an
   * unreadable dynamic section, or a file that names both -- and never a refusal.
   */
  readonly libc?: Libc | undefined;
  /** The operating system, when it is one a target can name. */
  readonly platform: Target['platform'] | undefined;
}

/**
 * What a `.node` file is for, read from the header of its format.
 *
 * Only the header, and what a `Target` can say: ELF is Linux, Mach-O is macOS and PE is Windows,
 * and the architecture is the machine field of each. A format this does not know is `undefined` on
 * both counts, which is "cannot tell" and never a refusal. For ELF it also reads the C library
 * (`elfLibc()`), which is what tells a musl addon from a glibc one (SIG-1250).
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
    const linux = bytes[7] === 0 || bytes[7] === 3;

    return {
      arches: [arch],
      libc: linux ? elfLibc(bytes, view) : undefined,
      platform: linux ? 'linux' : undefined,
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

/** The most a name read out of an ELF file is allowed to be, which no soname or interpreter is. */
const ELF_NAME_LIMIT = 256;

/** The most dynamic entries read from one file, which is several times what any library has. */
const ELF_DYNAMIC_LIMIT = 4096;

/**
 * The C library an ELF file was linked against, from what the dynamic loader would be told.
 *
 * Two places say it, and both are read from the **program headers**, which are what the loader
 * reads and what survive a stripped file (section headers do not): the interpreter a `PT_INTERP`
 * names (`/lib/ld-musl-x86_64.so.1`, `/lib64/ld-linux-x86-64.so.2`) and the libraries the dynamic
 * section lists as needed (`DT_NEEDED`). A shared object -- which is what an addon is -- has no
 * interpreter, so the needed list is the signal that matters: a musl build asks for
 * `libc.musl-<arch>.so.1`, or for the bare `libc.so` that a build cross-linked against musl
 * records, and a glibc build for `libc.so.6` and the other sonames only glibc has.
 *
 * It answers only when the file says **one** libc. A file naming neither -- statically linked, or
 * with no dependency on a libc at all -- and one that names both are `undefined`, "cannot tell",
 * and so is anything that does not parse: a header that points outside the file, a dynamic
 * section with no string table, a file cut short. Nothing here throws, and what it cannot read is
 * never held against the file.
 *
 * @param bytes - The ELF file.
 * @param view - A view over the same bytes.
 * @returns The libc, or `undefined` when the file does not say.
 */
function elfLibc(bytes: Uint8Array, view: DataView): Libc | undefined {
  const wide = bytes[4] === 2;
  const little = bytes[5] !== 2;
  const size = bytes.byteLength;

  // a word of the file's own width, as a number: a value too big for one is past the end of the file
  const word = (at: number): number =>
    at + (wide ? 8 : 4) > size
      ? Number.NaN
      : wide
        ? Number(view.getBigUint64(at, little))
        : view.getUint32(at, little);
  const half = (at: number): number => (at + 2 > size ? Number.NaN : view.getUint16(at, little));

  const phoff = word(wide ? 32 : 28);
  const entry = half(wide ? 54 : 42);
  const count = half(wide ? 56 : 44);

  if (!Number.isFinite(phoff + entry + count) || entry < (wide ? 56 : 32)) {
    return undefined;
  }

  const loads: { file: number; length: number; address: number }[] = [];
  let dynamic: { file: number; length: number } | undefined;
  let interpreter: string | undefined;

  const text = (at: number, limit: number): string | undefined => {
    if (!Number.isFinite(at) || at < 0 || at >= size) {
      return undefined;
    }

    const end = Math.min(size, at + Math.min(limit, ELF_NAME_LIMIT));
    const nul = bytes.indexOf(0, at);

    // a name that does not end inside what was allowed is not one
    return nul === -1 || nul >= end
      ? undefined
      : Buffer.from(bytes.subarray(at, nul)).toString('latin1');
  };

  for (let index = 0; index < count; index++) {
    const at = phoff + index * entry;

    if (at + entry > size) {
      return undefined;
    }

    const type = view.getUint32(at, little);
    const file = word(at + (wide ? 8 : 4));
    const address = word(at + (wide ? 16 : 8));
    const length = word(at + (wide ? 32 : 16));

    if (type === 1) {
      loads.push({ address, file, length });
    } else if (type === 2) {
      dynamic = { file, length };
    } else if (type === 3) {
      interpreter = text(file, length);
    }
  }

  const names = interpreter === undefined ? [] : [interpreter];

  if (dynamic && Number.isFinite(dynamic.file + dynamic.length)) {
    const width = wide ? 16 : 8;
    const needed: number[] = [];
    let strings: number | undefined;

    for (
      let index = 0;
      index < ELF_DYNAMIC_LIMIT &&
      (index + 1) * width <= dynamic.length &&
      dynamic.file + (index + 1) * width <= size;
      index++
    ) {
      const at = dynamic.file + index * width;
      const tag = wide ? Number(view.getBigInt64(at, little)) : view.getInt32(at, little);
      const value = word(at + width / 2);

      if (tag === 0) {
        break;
      }
      if (tag === 1) {
        needed.push(value);
      } else if (tag === 5) {
        strings = value;
      }
    }

    // the string table's address is virtual: the segment that holds it says where it is in the file
    const home = loads.find(
      (load) =>
        strings !== undefined &&
        strings >= load.address &&
        strings < load.address + load.length &&
        Number.isFinite(load.file)
    );

    if (strings !== undefined && home) {
      const base = home.file + (strings - home.address);

      for (const offset of needed) {
        const name = Number.isFinite(offset) ? text(base + offset, ELF_NAME_LIMIT) : undefined;

        if (name !== undefined) {
          names.push(name);
        }
      }
    }
  }

  // Android's libc is a bare `libc.so` too, beside the `libdl.so` and `libm.so` that musl has no
  // library of: a file that is not for either of the two says nothing about them
  if (names.some((name) => /^(?:libdl|libm|liblog|libandroid)\.so$/.test(name))) {
    return undefined;
  }

  const found = new Set(names.map(libcOfName).filter((libc): libc is Libc => libc !== undefined));

  return found.size === 1 ? [...found][0] : undefined;
}

/**
 * Which libc a library or interpreter name belongs to.
 *
 * Only names one libc has: `libgcc_s.so.1` and `libstdc++.so.6` are on both, and `libm.so.6` and
 * its siblings are glibc's and not musl's, which has no separate math, thread or `dl` library at
 * all.
 */
function libcOfName(name: string): Libc | undefined {
  if (
    /^(?:libc\.musl-[\w.-]+|ld-musl-[\w.-]+|libc\.so)$/.test(name.slice(name.lastIndexOf('/') + 1))
  ) {
    return 'musl';
  }

  return /^(?:libc\.so\.6|ld-linux[\w.-]*|libm\.so\.6|libdl\.so\.2|libpthread\.so\.0|librt\.so\.1)$/.test(
    name.slice(name.lastIndexOf('/') + 1)
  )
    ? 'glibc'
    : undefined;
}

let hosted: { libc: Libc | undefined } | undefined;

/**
 * The C library of the machine this is running on, which is the libc of a binary built for it.
 *
 * Only Linux has the question. Node's diagnostic report names the glibc it runs against and has no
 * such field under musl, which is the answer `detect-libc` reads too; and what the report does not
 * say is asked of the node executable's own interpreter, which names the loader it was linked for.
 * A host that neither settles is `undefined` -- "cannot tell", and never a refusal. Read once,
 * since a process does not change libc.
 *
 * @returns The libc, or `undefined` when the host is not Linux or does not say.
 */
export function hostLibc(): Libc | undefined {
  if (process.platform !== 'linux') {
    return undefined;
  }

  hosted ??= { libc: readHostLibc() };

  return hosted.libc;
}

function readHostLibc(): Libc | undefined {
  try {
    const report = process.report as unknown as {
      excludeNetwork: boolean;
      getReport: () => { header?: { glibcVersionRuntime?: unknown } };
    };
    const before = report.excludeNetwork;
    report.excludeNetwork = true;

    try {
      const header = report.getReport().header;

      if (typeof header?.glibcVersionRuntime === 'string') {
        return 'glibc';
      }
    } finally {
      report.excludeNetwork = before;
    }
  } catch {
    // no report on this node: the interpreter below is the other answer
  }

  try {
    const fd = openSync(process.execPath, 'r');

    try {
      const bytes = Buffer.alloc(8192);

      return binaryKind(bytes.subarray(0, readSync(fd, bytes, 0, bytes.length, 0))).libc;
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

/** What the machine running the toolchain is, as far as a target's libc is concerned. */
export interface Host {
  /** Whether a target is the machine itself. */
  readonly is: (target: Target) => boolean;
  /** The machine's own libc. */
  readonly libc: () => Libc | undefined;
}

/** The machine this is running on. */
const HOST: Host = { is: isHostTarget, libc: hostLibc };

/**
 * The C library a target's binary will have (SIG-1250).
 *
 * A `Target` is a platform and an architecture and has no libc, so this is decided rather than
 * read. The host's own target is built from the host's own runtime, which is the `node` or `bun`
 * that is running -- musl on Alpine -- and any other Linux target is a Bun cross-compile that
 * embeds npm's default `@oven/bun-linux-<arch>` package, which is glibc. Bun's `-musl` runtimes
 * are not something `--target` can name. Only Linux has the question, so every other target is
 * `undefined`.
 *
 * @param target - What is being packaged for.
 * @param host - What the machine is, which a test replaces to be a musl host on any machine.
 * @returns The libc, or `undefined` when the target is not Linux or the host does not say.
 */
export function targetLibc(target: Target, host: Host = HOST): Libc | undefined {
  if (target.platform !== 'linux') {
    return undefined;
  }

  return host.is(target) ? host.libc() : 'glibc';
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
  /**
   * Whether the binary hooks the module loader, because it carries an addon for some target
   * (SIG-1258). The entry then runs `installAddonHook()` before anything else does, and under Node
   * the bundle's `require` is wrapped to ask it when the single executable's own has refused.
   */
  readonly hook?: boolean;
  /** The module the bundle starts at, which is where the helper is looked for from. */
  readonly input: string;
  /** Which runtime the binary is made with. */
  readonly runtime: Runtime;
}

/** The module id of what installs the hook, which the entry imports first. */
const HOOK_MODULE = 'sigil:addon-hook';

/** What a plugin hook can ask of the bundler, which is all the helper needs. */
interface Resolver {
  resolve(id: string, importer: string): Promise<{ id: string } | null>;
}

/**
 * The helper module, resolved from the entry's directory, which is where an app finds it.
 *
 * @param context - The plugin context.
 * @param input - The module the bundle starts at.
 * @returns Its id, or `undefined` when the app's `@ttylabs/sigil` has no `internal/addon`.
 */
async function helperFor(context: Resolver, input: string): Promise<string | undefined> {
  return (await context.resolve(HELPER, input))?.id;
}

/**
 * The module with an `import` of the hook put before everything else in it, after a hashbang,
 * which is only a hashbang on the first line.
 */
function withHookImport(code: string): string {
  const line = code.startsWith('#!') ? code.indexOf('\n') + 1 || code.length : 0;

  return `${code.slice(0, line)}import ${JSON.stringify(HOOK_MODULE)};\n${code.slice(line)}`;
}

/**
 * What a module made for a package that imports `node-gyp-build` or `bindings` is called:
 * `sigil:loader/<which>/<its version>/<the importing package>`. The version is part of it because two
 * installed versions of one package are one name, and each asks for its own addons; a version holds no
 * `/` and a scoped name does, which is why the name is last.
 */
const LOADER = 'sigil:loader/';

/** The two loaders that look for an addon on disk, and the helper that answers for each. */
const LOADERS: Readonly<Record<string, string>> = {
  bindings: 'bindingsFor',
  'node-gyp-build': 'gypBuild',
};

/**
 * The plugin that turns each `.node` file the graph reaches into a module that loads it.
 *
 * `load` rather than `transform`, because a `.node` file has no source to transform: rolldown asks
 * for it and cannot read it, which is the `UNLOADABLE_DEPENDENCY` an app got before. The module it
 * answers with exports **as `module.exports`**, which is how an ES module says what `require()` of
 * it gives -- the packages that load an addon do it from CommonJS, and want the addon and not a
 * namespace around it.
 *
 * The module holds no bytes and no runtime-specific code. It asks `requireAddon()` for the file by
 * the package it is in and its path there, and what the binary carries is decided per target outside
 * the bundle: a bundle is shared by every target of a run, and a Linux binary and a macOS one carry
 * different files of the same package. A file the target's binary does not carry is a missing module
 * to whoever required it, which is what a platform switch written as a chain of `try`s is waiting for.
 * Bun would extract an addon it saw through a plain `require()` to the temporary directory by
 * itself, which was measured and is not used: it checks nothing but the size, and a `noexec`
 * temporary directory refuses it.
 *
 * With `hook` it also makes the entry install the loader hook first, and wraps a Node bundle's
 * `require`; see `installAddonHook()`. And with it, a package's import of `node-gyp-build` or
 * `bindings` -- which look for the addon on disk before they require it, so no loader hook can answer
 * for them -- is a module made for that package that answers from what the binary carries
 * (`gypBuild()` and `bindingsFor()`).
 *
 * @param options - Where to start, and which runtime.
 * @returns The plugin, and a function that answers what it found -- in the order it was loaded,
 *   with each addon's importers once the bundle has been generated -- and one that names the packages
 *   whose `node-gyp-build` or `bindings` it replaced.
 */
export function addonPlugin(options: AddonPluginOptions): {
  readonly addons: () => readonly Addon[];
  readonly plugin: Plugin;
  readonly served: () => readonly string[];
} {
  const { hook = false, input, runtime } = options;
  const loaded = new Map<string, Addon>();
  const served = new Set<string>();

  /** The helper, which the entry's directory is where an app resolves it from. */
  const helperOf = async (context: Resolver, id: string): Promise<string> => {
    const helper = await helperFor(context, input);

    if (helper === undefined) {
      throw new CLIError(
        `Cannot embed the native addon ${escapeControls(id)}: the app's @ttylabs/sigil has no ${HELPER}, which a packaged binary loads it with. Install the @ttylabs/sigil version @ttylabs/cli was built with.`
      );
    }

    return helper;
  };

  const plugin: Plugin = {
    name: 'sigil:addons',

    /** The Node bundle's own `require`, wrapped, before anything in it runs. */
    banner: () => (hook && runtime === 'node' ? ADDON_REQUIRE_PRELUDE : ''),

    resolveId: {
      filter: {
        id: /^(?:sigil:addon-hook|node-gyp-build(?:\/(?:index|node-gyp-build)(?:\.js)?)?|bindings)$/,
      },
      async handler(source: string, importer: string | undefined) {
        if (source === HOOK_MODULE) {
          return hook ? { id: HOOK_MODULE } : null;
        }

        // `node-gyp-build` and `bindings` look for the addon on disk before they require it, which
        // no loader hook can answer, and what they would find in a bundle is the bundle. Each package
        // that imports one gets a module in its place that answers from what the binary carries, made
        // for that package: who asked is what a bundle still knows, and where it is is not
        if (!hook || importer === undefined || !isAbsolute(importer)) {
          return null;
        }

        const resolved = await this.resolve(source, importer, { skipSelf: true });
        const which = source.startsWith('bindings') ? 'bindings' : 'node-gyp-build';

        if (!resolved || resolved.external || nameOf(packageDirOf(resolved.id)) !== which) {
          return null;
        }

        const asking = packageDirOf(importer);
        const asker = nameOf(asking);

        served.add(asker);
        return { id: `${LOADER}${which}/${versionOf(asking)}/${asker}` };
      },
    },

    /** The entry imports the hook module first, so it runs before any module that loads an addon. */
    transform: {
      filter: { id: { include: [/./] } },
      handler(code: string, id: string) {
        // by what rolldown says is the entry and not by comparing paths: it names the real path
        // of a file, and an app reached through a symlink (`/tmp` on macOS) is spelled another way
        // in `input`, which left the hook out of a binary that was reported as built
        if (!hook || !this.getModuleInfo(id)?.isEntry) {
          return null;
        }

        return { code: withHookImport(code), map: null };
      },
    },

    load: {
      filter: { id: /(?:\.node|^sigil:addon-hook|^sigil:loader\/.*)$/ },
      async handler(id: string) {
        if (id.startsWith(LOADER)) {
          const [which = '', version = '', ...asker] = id.slice(LOADER.length).split('/');
          const helper = await helperOf(this, id);

          return {
            code: [
              `import { ${LOADERS[which]} } from ${JSON.stringify(helper)};`,
              // by version as well as name, as `requireAddon()` is asked below
              `const loader = ${LOADERS[which]}(${JSON.stringify(asker.join('/'))}, ${JSON.stringify(version)});`,
              // `module.exports` is what a `require()` reads and `default` is what an `import` of a
              // CommonJS package gets, from a static import, a namespace or `import()`
              `export { loader as default, loader as 'module.exports' };`,
            ].join('\n'),
            moduleType: 'js',
          };
        }

        if (id === HOOK_MODULE) {
          const helper = await helperOf(this, id);

          return {
            code: `import { installAddonHook } from ${JSON.stringify(helper)};\ninstallAddonHook();`,
            moduleType: 'js',
          };
        }

        const bytes = readFileSync(id);
        const hash = createHash('sha256').update(bytes).digest('hex');
        const name = addonName(id);
        const kind = binaryKind(bytes);
        const key = addonKey(name, hash);
        const owner = packageDirOf(id);
        const path = relative(owner, id).split(sep).join('/');
        const helper = await helperOf(this, id);
        const version = versionOf(owner);

        loaded.set(id, {
          arches: kind.arches,
          file: id,
          hash,
          dependents: [],
          libc: kind.libc,
          importers: [],
          key,
          name,
          package: nameOf(owner),
          path,
          platform: kind.platform,
          size: bytes.byteLength,
          version,
        });

        return {
          code: [
            `import { requireAddon } from ${JSON.stringify(helper)};`,
            // and the version, since two installed copies of one package are one name and one path
            `const addon = requireAddon(${JSON.stringify(nameOf(owner))}, ${JSON.stringify(path)}, ${JSON.stringify(version)});`,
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

  return { addons: () => [...loaded.values()], plugin, served: () => [...served] };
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
 * On Linux the C library is part of what an addon is for (SIG-1250): a musl build does not load
 * in a glibc binary or the reverse, and fails the first time it is required. An addon that says
 * which libc it was linked against is held to the target's (`targetLibc()`), and one that says
 * nothing -- statically linked, no libc dependency, a header that does not parse -- is not
 * counted against it, the way an addon with no readable header is not.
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
 * @param host - The machine, which a test replaces to be a musl host on a glibc machine.
 * @returns The warnings, one to a loader and target.
 * @throws A `CLIError` naming the target, the loader and the addons it has.
 */
export function assertAddonsFit(
  addons: readonly Addon[],
  targets: readonly Target[],
  host: Host = HOST
): string[] {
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
      const libc = targetLibc(target, host);

      if (known.some((addon) => fits(addon, target, libc))) {
        continue;
      }

      const has = known
        .map((addon) => `${escapeControls(basename(addon.file))} (${describeAddon(addon)})`)
        .join(', ');

      // an addon for the target's platform and architecture and not its libc is a different mistake,
      // with a different way out, than one for another platform
      const wrongLibc = known.some((addon) => fits(addon, target, undefined));
      const where = `${target.platform}-${target.arch}${libc ? ` (${libc})` : ''}`;

      if (isOptional(loader, group)) {
        warnings.push(
          `${escapeControls(ownerOf(loader))} is an optional dependency and its native addon is for another ${wrongLibc ? 'C library' : 'platform'} than ${where}: the bundle has ${has}. It cannot load on that target, so on it what imports the package must cope with its absence.`
        );
        continue;
      }

      if (wrongLibc) {
        throw new CLIError(
          `Cannot package for ${where}: the native addon ${escapeControls(ownerOf(loader))} loads is for another C library. The bundle has ${has}.\n  ${libcAdvice(target, libc, host)}`
        );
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

/**
 * Whether an addon is for a target, and for its libc when both say one.
 *
 * @param addon - The addon.
 * @param target - The target.
 * @param libc - The libc of the target's binary. `undefined` asks about the platform and the
 *   architecture alone.
 */
function fits(addon: Addon, target: Target, libc: Libc | undefined): boolean {
  return (
    addon.platform === target.platform &&
    addon.arches.includes(target.arch) &&
    (libc === undefined || addon.libc === undefined || addon.libc === libc)
  );
}

/** What can be done about an addon for the wrong libc, which depends on whether the target is the host. */
function libcAdvice(target: Target, libc: Libc | undefined, host: Host): string {
  const want = libc === 'musl' ? 'musl' : 'glibc';
  const name = libc === 'musl' ? '-musl' : '-gnu';
  const other = libc === 'musl' ? 'glibc' : 'musl';

  if (host.is(target)) {
    return `A binary for this machine is a ${want} one, like the runtime it embeds, and an addon linked against ${other} fails the first time it is loaded. Install the package's ${want} build (a napi-rs package spells it \`${name}\`) -- a package manager installs only the one it chooses for this machine unless it is told otherwise. It is not downloaded.`;
  }

  return `A binary for ${target.platform}-${target.arch} is a ${want} one: \`--target\` has no musl targets, so a Linux target other than the host carries the glibc Bun runtime. An addon linked against ${other} fails the first time it is loaded. Install the package's glibc build for ${target.arch} (a napi-rs package spells it \`-gnu\`), or package on a musl machine for a musl binary. It is not downloaded.`;
}

/** What an addon is for, as a target spells it. */
export function describeAddon(addon: Addon): string {
  const libc = addon.libc === undefined ? '' : addon.libc === 'musl' ? '-musl' : '-gnu';

  return `${addon.platform ?? 'unknown'}-${addon.arches.join('+')}${libc}`;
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

/** What a package calls itself, or its directory when its manifest does not say. */
function nameOf(directory: string): string {
  return manifestName(directory) ?? basename(directory);
}

/**
 * The version a manifest says, or `0.0.0` when it says none: what a binary's list of addons records
 * for the package a file is in, and what a module made for the file asks for.
 *
 * @param manifest - The parsed `package.json`.
 * @returns The version.
 */
export function manifestVersion(manifest: { version?: unknown }): string {
  return typeof manifest.version === 'string' ? manifest.version : '0.0.0';
}

/** The version in a directory's `package.json`, as `manifestVersion()` reads one. */
function versionOf(directory: string): string {
  try {
    return manifestVersion(
      JSON.parse(readFileSync(join(directory, 'package.json'), 'utf-8')) as { version?: unknown }
    );
  } catch {
    return manifestVersion({});
  }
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

/** One `.node` file the loader hook of a built app answers with. */
export interface HookAddon {
  /** The file, with its links followed. */
  readonly file: string;
  /** Whether it is what `require('<package>')` is. */
  readonly main: boolean;
  /** The package it is in. */
  readonly package: string;
  /** Where it is in the package, with `/` for a separator. */
  readonly path: string;
  readonly version: string;
}

/**
 * What the loader hook of a built app is given (SIG-1261).
 *
 * Known in two halves: the addons are a fact about the manifests the app lists, known before the
 * graph, and what the inlined packages declare is a fact about the graph, known when it is
 * complete -- which is why `needs` can only be filled in by a pass that has seen one.
 */
export interface BuiltHookPlan {
  /** The addons of the packages `build.addons` lists, copied beside the output. */
  readonly addons: readonly HookAddon[];
  /** The listed names whose installed tree carries an addon for the host, which is a name that is not unused. */
  readonly listed: readonly string[];
  /** The names the inlined packages declare and the bundle did not inline, and who declares each. */
  readonly needs: Readonly<Record<string, readonly string[]>>;
  /** For each package that declares one, the packages that declare it in turn. */
  readonly via: Readonly<Record<string, readonly string[]>>;
}

/** What a build that carries addons needs to know. */
export interface BesideOptions {
  /**
   * What the app's loader hook is to be given, when something is (SIG-1261): the module is made
   * and the entry imports it. Left out when there is nothing to answer for -- the app then installs
   * no hook and imports no part of one.
   */
  readonly hook?: BuiltHookPlan;
  /**
   * Asked once the graph is complete, to say what the inlined packages declare. Given only to a
   * pass that does not have it yet (`hook` carries it otherwise): when it finds something, the pass
   * stops with an `InstallHook` for `bundleApp()` to run again with it.
   *
   * @param modules - The id of every module in the graph.
   */
  readonly discover?: (modules: readonly string[]) => Pick<BuiltHookPlan, 'needs' | 'via'>;
  /** The module the bundle starts at, which is where the helper is looked for from. */
  readonly input: string;
  /**
   * The packages whose addons are carried: `build.addons`.
   *
   * A package matches an addon when it is the package the file is in, or any package whose code
   * reaches it -- the loader that picks a platform's package, and the app's own dependency in front
   * of that. So the name an app lists is the one it depends on.
   */
  readonly carry: readonly string[];
  /**
   * Hands the bundle the refusal to throw as itself, because rolldown wraps what a hook throws.
   * Called with an `ExternalizeAddons` when a package that is not listed reaches an addon.
   */
  readonly refuse: (error: Error) => void;
  /** The app's root, which is what tells its own modules from a package's. */
  readonly root: string;
}

/** A package a build leaves as an import, because it reaches an addon that nothing lists. */
export interface AddonExternal {
  /** The addons it reaches, as the files are called, sorted. */
  readonly addons: readonly string[];
  /**
   * What the files are for, as a target spells it -- `darwin-arm64`, `linux-x64-musl` -- sorted, and
   * only the ones the file's header says.
   */
  readonly kinds: readonly string[];
  /** The packages whose code loads them, which is what `build.addons` can name to carry them. */
  readonly loaders: readonly string[];
  /** The package to leave as an import: the one the app's own code imports. */
  readonly package: string;
}

/**
 * The refusal that makes a build run again, with packages left as imports.
 *
 * Which package to leave out is only known once the graph is, and the graph is only built by
 * bundling, so the first pass stops at the end of the build -- before anything is rendered or
 * written -- and says what the second is to leave out. Never reaches a user: `bundleApp()` catches
 * it, and a second pass that names every package it asked for reaches none of the addons.
 */
export class ExternalizeAddons extends Error {
  /** The packages to leave as imports, and why. */
  readonly found: readonly AddonExternal[];

  constructor(found: readonly AddonExternal[]) {
    super(
      `Leaving ${found.map((one) => escapeControls(one.package)).join(', ')} as an import for the native addons they reach`
    );
    this.name = 'ExternalizeAddons';
    this.found = found;
  }
}

/**
 * The refusal that makes a build run again with the loader hook installed (SIG-1261).
 *
 * What the inlined packages declare is only known once the graph is, and the module that makes the
 * hook is part of the graph, so the first pass stops at the end of the build -- before anything is
 * rendered or written -- and says what the second is to install. An app whose inlined packages
 * declare nothing the bundle left out never sees it and is bundled once. Never reaches a user.
 */
export class InstallHook extends Error {
  /** What the second pass installs. */
  readonly plan: BuiltHookPlan;

  constructor(plan: BuiltHookPlan) {
    super('Installing a loader hook for what the inlined packages look for at run time');
    this.name = 'InstallHook';
    this.plan = plan;
  }
}

/**
 * The plugin for `sigil build`: carry the addons of the packages the app lists, beside the output
 * (SIG-1249).
 *
 * A build writes a directory of modules and an addon has nowhere to be in it but beside them, so
 * each addon of a listed package is written to `addons/` in the output -- the same asset a Bun
 * binary embeds, with the same name (`addonKey()`) -- and the module that stands in for the
 * `.node` file loads it from there. What loads it is Node's own `require()` of the file, from a
 * `createRequire()` at the chunk, which is what `require('./x.node')` was before it was bundled:
 * the file is the app's own, installed with the rest of the build, so there is nothing to extract,
 * nothing to cache and nothing to check the bytes of on every start, which is what
 * `loadAddon()` does for a file that has to be written somewhere the user did not put it. The URL
 * is rolldown's `import.meta.ROLLUP_FILE_URL_<ref>`, because a chunk is in `chunks/` and the
 * entry is not, and which one a module ends up in is not known when it is loaded.
 *
 * Nothing is guessed from the app's source. A package that reaches an addon and is **not** listed
 * is the app having said nothing, and what a bundle can do for that is leave the package as an
 * import -- what `--external` says -- so the build stops once the graph is known, at `buildEnd`,
 * and throws `ExternalizeAddons` for `bundleApp()` to run again with them left out. The package
 * is the one the app's own code imports, **by the name it writes in the import** (an alias
 * installs one package under another's name, and `external` matches the specifier), whichever
 * package further down loads the file, because
 * that is the one the app's own manifest has to name for a package manager to install: leaving the
 * loader out instead would leave an import that resolves from the package that is no longer there.
 *
 * A package that finds its addon at run time -- by a name it builds from `process` -- reaches no
 * `.node` file, and once inlined it looks from `dist/` and finds nothing (SIG-1261). So the entry
 * also imports a module that installs `installBuildHook()` with what the build knows: the addons of
 * the listed packages' installed trees, which this writes beside the output whether the graph
 * reached them or not, and the names the inlined packages declare that the bundle did not inline.
 * The second is only known once the graph is, which is why `discover` and `InstallHook` exist; an
 * app that needs neither has no such module.
 *
 * @param options - Which packages, which app, and where a refusal goes.
 * @returns The plugin, what it carried, and the listed packages that matched no addon.
 */
export function addonsBesidePlugin(options: BesideOptions): {
  readonly addons: () => readonly Addon[];
  readonly plugin: Plugin;
  readonly unused: () => readonly string[];
} {
  const { carry, discover, hook, input, refuse } = options;
  const root = realpathOf(options.root);
  const loaded = new Map<string, Addon>();
  /** What was written beside the output, by the name it was written under: once, whoever asked first. */
  const emitted = new Map<string, string>();
  /** What the hook answers with, which the graph did not reach and is not asked about. */
  const carriedByTree = new Map<string, Addon>();
  const owners = new Map<string, string | undefined>();
  /** The package names the app's own code imports, by the module each resolved to. */
  const imported = new Map<string, Set<string>>();
  let unused: readonly string[] = [...carry];

  /**
   * The directory of the package a module is in: the nearest manifest that **names** a package, or
   * the app's root, whichever is first. A `{ "type": "module" }` in a `dist/` or under `src/` is
   * not a package, so a nameless manifest does not make the app's source one.
   */
  const ownerOf = (file: string): string | undefined => {
    const start = dirname(file);

    if (!owners.has(start)) {
      let found: string | undefined;

      for (let at = start; ; at = dirname(at)) {
        if (at === root || manifestName(at) !== undefined) {
          found = at;
          break;
        }

        if (dirname(at) === at) {
          break;
        }
      }

      owners.set(start, found);
    }

    return owners.get(start);
  };

  /** Whether a module is the app's own, which no package can be left as an import for. */
  const isOwn = (file: string): boolean => !isAbsolute(file) || ownerOf(file) === root;

  /** The name of the package a module is in, when it has one. */
  const packageOf = (file: string): string | undefined => {
    const directory = isAbsolute(file) ? ownerOf(file) : undefined;
    return directory === undefined ? undefined : manifestName(directory);
  };

  /** Writes a file beside the output, or says where it already is. */
  const emit = (
    context: { emitFile(file: { fileName: string; source: Uint8Array; type: 'asset' }): string },
    key: string,
    bytes: Uint8Array
  ): string => {
    let reference = emitted.get(key);

    if (reference === undefined) {
      reference = context.emitFile({ fileName: key, source: bytes, type: 'asset' });
      emitted.set(key, reference);
    }

    return reference;
  };

  /** What the build knows of a `.node` file, which is what its note and its checks read. */
  const record = (
    into: Map<string, Addon>,
    file: string,
    bytes: Uint8Array,
    owner: Pick<Addon, 'package' | 'path' | 'version'>
  ) => {
    const hash = createHash('sha256').update(bytes).digest('hex');
    const name = addonName(file);
    const kind = binaryKind(bytes);
    const key = addonKey(name, hash);

    into.set(file, {
      arches: kind.arches,
      dependents: [],
      file,
      hash,
      importers: [],
      key,
      libc: kind.libc,
      name,
      package: owner.package,
      path: owner.path,
      platform: kind.platform,
      size: bytes.byteLength,
      version: owner.version,
    });

    return { hash, key };
  };

  const plugin: Plugin = {
    name: 'sigil:addons-beside',

    /**
     * Records which package an import of the app's own names, and which module it lands on.
     *
     * `external` matches the specifier an import is written with, and a package's manifest can name
     * it something else -- `"hash": "npm:real-hash"` installs `real-hash` as `hash` -- so the name to
     * leave out is the one the app wrote, and a relative import has none.
     */
    resolveId: {
      filter: { id: /^[@\w]/ },
      async handler(source: string, importer: string | undefined) {
        if (source === HOOK_MODULE) {
          return hook === undefined ? null : { id: HOOK_MODULE };
        }

        if (
          importer === undefined ||
          !isAbsolute(importer) ||
          isAbsolute(source) ||
          source.startsWith('node:') ||
          !isOwn(importer)
        ) {
          return null;
        }

        const resolved = await this.resolve(source, importer, { skipSelf: true });

        if (resolved && !resolved.external) {
          const parts = source.split('/');
          const name = source.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
          const known = imported.get(resolved.id) ?? new Set<string>();
          known.add(name);
          imported.set(resolved.id, known);
        }

        return null;
      },
    },

    /**
     * The entry imports the hook module first, so it runs before any module that resolves
     * something. Registered only for a build with a hook, so every other build does not cross into
     * JavaScript for each module to be told nothing.
     */
    ...(hook === undefined
      ? {}
      : {
          transform: {
            filter: { id: { include: [/./] } },
            handler(this: TransformPluginContext, code: string, id: string) {
              return this.getModuleInfo(id)?.isEntry
                ? { code: withHookImport(code), map: null }
                : null;
            },
          },
        }),

    load: {
      filter: { id: /(?:\.node|^sigil:addon-hook)$/ },
      async handler(id: string) {
        if (id === HOOK_MODULE) {
          const helper = await helperFor(this, input);

          if (hook === undefined) {
            return null;
          }

          if (helper === undefined) {
            throw new CLIError(
              `Cannot install the loader hook the inlined packages need: the app's @ttylabs/sigil has no ${HELPER}, which installs it. Install the @ttylabs/sigil version @ttylabs/cli was built with.`
            );
          }

          // every file of the packages that are listed, which is not the graph's to say: a
          // platform package the loader names at run time is in none. Written once, under the
          // name that is made of its bytes, whether the graph reached it too or not
          const addons = hook.addons.map((one) => {
            const bytes = readFileSync(one.file);
            const { hash, key } = record(carriedByTree, one.file, bytes, one);

            return `{ file: import.meta.ROLLUP_FILE_URL_${emit(this, key, bytes)}, hash: ${JSON.stringify(hash)}, main: ${one.main}, package: ${JSON.stringify(one.package)}, path: ${JSON.stringify(one.path)}, version: ${JSON.stringify(one.version)} }`;
          });

          return {
            code: [
              `import { installBuildHook } from ${JSON.stringify(helper)};`,
              `installBuildHook({`,
              `  addons: [${addons.join(', ')}],`,
              // where the bundle is, which is where an installed package is looked for from
              `  base: import.meta.url,`,
              `  needs: ${JSON.stringify(hook.needs)},`,
              `  via: ${JSON.stringify(hook.via)},`,
              `});`,
            ].join('\n'),
            moduleType: 'js',
          };
        }

        const bytes = readFileSync(id);
        const { key } = record(loaded, id, bytes, {
          package: nameOf(packageDirOf(id)),
          path: relative(packageDirOf(id), id).split(sep).join('/'),
          version: versionOf(packageDirOf(id)),
        });

        const reference = emit(this, key, bytes);

        return {
          code: [
            `import { createRequire } from 'node:module';`,
            `import { fileURLToPath } from 'node:url';`,
            `const addon = createRequire(import.meta.url)(fileURLToPath(import.meta.ROLLUP_FILE_URL_${reference}));`,
            `export { addon as 'module.exports' };`,
          ].join('\n'),
          moduleType: 'js',
        };
      },
    },

    /**
     * The graph is complete here and nothing has been rendered, which is the cheapest moment to
     * ask what reaches each addon.
     */
    buildEnd(error?: Error) {
      if (error) {
        return;
      }

      const importersOf = (module: string): string[] => {
        const info = this.getModuleInfo(module);
        return [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
      };

      const listed = new Set(carry);
      const used = new Set<string>();
      const external = new Map<
        string,
        { addons: Set<string>; kinds: Set<string>; loaders: Set<string> }
      >();

      for (const [id, addon] of loaded) {
        // every module that reaches the file, itself included
        const reaching = new Set<string>([id]);
        for (const next of reaching) {
          for (const importer of importersOf(next)) {
            reaching.add(importer);
          }
        }

        // a listed name is the package's own or the one the app imports it by, which differ for an alias
        const matched = new Set<string>();
        for (const module of reaching) {
          for (const name of [packageOf(module), ...(imported.get(module) ?? [])]) {
            if (name !== undefined && listed.has(name)) {
              matched.add(name);
            }
          }
        }

        if (matched.size) {
          for (const name of matched) {
            used.add(name);
          }
          continue;
        }

        // what the app's own code imports, among the modules that reach the file: the packages a
        // manifest has to name for them to be installed
        const boundary = new Set<string>();
        for (const module of reaching) {
          if (isOwn(module) || !importersOf(module).some(isOwn)) {
            continue;
          }

          // the specifier the app wrote, and nothing else: a package imported by a path has none
          const names = imported.get(module);
          if (names === undefined) {
            boundary.clear();
            break;
          }
          for (const name of names) {
            boundary.add(name);
          }
        }

        const loaders = new Set<string>();
        for (const importer of importersOf(id)) {
          const name = isOwn(importer) ? undefined : packageOf(importer);
          if (name !== undefined) {
            loaders.add(name);
          }
        }
        const owner = isOwn(id) ? undefined : packageOf(id);
        if (!loaders.size && owner !== undefined) {
          loaders.add(owner);
        }

        if (!boundary.size) {
          // what can still be done is to carry it, which needs no name to leave out
          const lists = [...loaders].map((name) => `"${escapeControls(name)}"`).join(' or ');
          refuse(
            new CLIError(
              `Cannot build: the native addon ${escapeControls(displayPath(id))} is loaded by the app's own code, by a package the app imports by a path or through an alias, or from outside the app's root, so there is no package name to leave as an import for it.\n  ${lists ? `List ${lists} in "build.addons" in sigil.json to carry the addon, or run` : 'Run'} "sigil package", which carries the addon inside the binary.`
            )
          );
          this.error(
            `Cannot build: the native addon ${escapeControls(displayPath(id))} cannot be carried`
          );
        }

        const kind = describeAddon(addon);

        for (const name of boundary) {
          const group = external.get(name) ?? {
            addons: new Set<string>(),
            kinds: new Set<string>(),
            loaders: new Set<string>(),
          };
          group.addons.add(basename(id));
          if (addon.platform !== undefined) {
            group.kinds.add(kind);
          }
          for (const loader of loaders) {
            group.loaders.add(loader);
          }
          external.set(name, group);
        }
      }

      // a listed package whose own tree carries an addon is not unused for the graph never having
      // reached it: the platform package a loader names at run time is in none. One that carries
      // nothing is still warned about, whatever another listed package carries
      const found = new Set(hook?.listed);
      unused = carry.filter((name) => !used.has(name) && !found.has(name));

      if (external.size) {
        const error = new ExternalizeAddons(
          [...external]
            .sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
            .map(([name, group]) => ({
              addons: [...group.addons].sort(),
              kinds: [...group.kinds].sort(),
              loaders: [...group.loaders].sort(),
              package: name,
            }))
        );
        refuse(error);
        this.error(error.message);
      }

      // what the inlined packages look for when they run, which is known now and not before: a
      // pass that has not been told stops here, and the next has the hook in it
      const needed = discover?.([...this.getModuleIds()]);

      if (needed !== undefined && Object.keys(needed.needs).length) {
        const error = new InstallHook({
          addons: hook?.addons ?? [],
          listed: hook?.listed ?? [],
          ...needed,
        });
        refuse(error);
        this.error(error.message);
      }
    },
  };

  return {
    // what the graph reached, and what the hook carries beside it: a file both name is one, by
    // the name it is written under, since a link gives it a second path (SIG-1483)
    addons: () => [
      ...new Map([...carriedByTree, ...loaded].map(([, addon]) => [addon.key, addon])).values(),
    ],
    plugin,
    unused: () => unused,
  };
}

/** A path with its links followed, or as it was where there is nothing to follow. */
function realpathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
