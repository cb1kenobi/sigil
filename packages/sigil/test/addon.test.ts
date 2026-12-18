import {
  bindingsFor,
  embedAddons,
  embeddedAddons,
  extractAddon,
  findAddon,
  gypBuild,
  loadAddon,
  requireAddon,
  type EmbeddedAddon,
} from '../src/internal/addon.js';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What a binary runs to load an addon it carries (SIG-1246). The bytes here are not a real addon:
 * `dlopen` is the one thing replaced, and what is under test is the file -- where it goes, when it is
 * written again, and that nothing half-written is ever under its name.
 */

const BYTES = Uint8Array.from({ length: 4096 }, (_, i) => (i * 7 + 3) % 256);
const HASH = createHash('sha256').update(BYTES).digest('hex');

/** The file an addon of these bytes is written to in a directory. */
const FILE = (dir: string): string => join(dir, `thing-${HASH.slice(0, 16)}.node`);

describe('extractAddon', () => {
  it('should write the addon to a file named by a hash of its bytes, once', () => {
    const dir = tempDir('sigil-addon-');
    const bytes = vi.fn(() => BYTES);

    const file = extractAddon('thing', HASH, BYTES.length, bytes, { dir });
    expect(file).toBe(FILE(dir));
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);

    // a second start reuses it, and never reads the binary's own copy
    const before = statSync(file);
    expect(extractAddon('thing', HASH, BYTES.length, bytes, { dir })).toBe(file);
    expect(bytes).toHaveBeenCalledTimes(1);
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
    expect(statSync(file).ino).toBe(before.ino);
  });

  it('should accept the binary handing it an ArrayBuffer, which is what getRawAsset() returns', () => {
    const dir = tempDir('sigil-addon-');
    const buffer = BYTES.buffer.slice(BYTES.byteOffset, BYTES.byteOffset + BYTES.byteLength);

    const file = extractAddon('thing', HASH, BYTES.length, () => buffer as ArrayBuffer, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write a truncated file again, and not load it', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(FILE(dir), BYTES.subarray(0, 1000));

    const file = extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write a file of the right size and the wrong bytes again', () => {
    // what Bun's own extraction loads, because it checks the size and nothing else
    const dir = tempDir('sigil-addon-');
    const corrupt = Uint8Array.from(BYTES);
    corrupt[2000] = (corrupt[2000]! + 1) % 256;
    writeFileSync(FILE(dir), corrupt);

    const file = extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
  });

  it('should write an empty file again', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(FILE(dir), '');

    expect(readFileSync(extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir }))).toEqual(
      Buffer.from(BYTES)
    );
  });

  it('should make the directory, and leave no temporary file behind', () => {
    const dir = join(tempDir('sigil-addon-'), 'a', 'b');

    extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir });
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);
  });

  it('should say where it could not write, and leave nothing at the name', () => {
    // a directory that cannot be made, because a file is where it would go
    const dir = tempDir('sigil-addon-');
    writeFileSync(join(dir, 'file'), 'x');

    expect(() =>
      extractAddon('thing', HASH, BYTES.length, () => BYTES, { dir: join(dir, 'file', 'sub') })
    ).toThrow(/could not be written to/);
    expect(readdirSync(dir)).toEqual(['file']);
  });

  it('should refuse a copy that does not match the hash, and write nothing', () => {
    const dir = tempDir('sigil-addon-');
    const other = Uint8Array.from(BYTES).reverse();

    expect(() => extractAddon('thing', HASH, BYTES.length, () => other, { dir })).toThrow(
      /not the one it was built with/
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it('should accept a second instance that wrote the file while this one was writing', () => {
    // the rename would be refused on Windows because the other instance has the file loaded; here
    // the other instance is a `bytes()` that puts the file there, and the answer is the same file
    const dir = tempDir('sigil-addon-');
    const file = extractAddon(
      'thing',
      HASH,
      BYTES.length,
      () => {
        writeFileSync(FILE(dir), BYTES);
        return BYTES;
      },
      { dir }
    );

    expect(file).toBe(FILE(dir));
    expect(readFileSync(file)).toEqual(Buffer.from(BYTES));
    expect(readdirSync(dir)).toEqual([`thing-${HASH.slice(0, 16)}.node`]);
  });

  it('should name a path in the message with no control character in it', () => {
    const dir = tempDir('sigil-addon-');
    writeFileSync(join(dir, 'file'), 'x');

    let message = '';
    try {
      extractAddon('th\u001B]0;PWNED\u0007ing', HASH, BYTES.length, () => BYTES, {
        dir: join(dir, 'file', 'sub'),
      });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('th\\x1B]0;PWNED\\x07ing');
    expect(message).not.toContain('\u001B');
  });
});

describe('loadAddon', () => {
  it('should load the file it wrote, and answer what loading it exported', () => {
    const dir = tempDir('sigil-addon-');
    const dlopen = vi.fn((module: { exports: unknown }, _file: string) => {
      module.exports = { loaded: true };
    });

    const exports = loadAddon('thing', HASH, BYTES.length, () => BYTES, { dir, dlopen });
    expect(exports).toEqual({ loaded: true });
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(FILE(dir));
  });

  it('should write the file under the cache directory when it is not told where', () => {
    // `XDG_CACHE_HOME` is read on every platform, and the rest are what the platform's own cache
    // directory is made of, so none of them can send the file to the real one
    const dlopen = vi.fn();
    const dir = tempDir('sigil-addon-home-');

    vi.stubEnv('HOME', dir);
    vi.stubEnv('USERPROFILE', dir);
    vi.stubEnv('LOCALAPPDATA', dir);
    vi.stubEnv('XDG_CACHE_HOME', dir);
    try {
      expect(() => loadAddon('thing', HASH, BYTES.length, () => BYTES, { dlopen })).not.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(dlopen).toHaveBeenCalledTimes(1);
    expect(dlopen.mock.calls[0]?.[1]).toBe(join(dir, 'sigil', 'addons', basename(FILE(dir))));
  });
});

/** An embedded addon for the lookup tests, whose bytes are never read. */
function embedded(pkg: string, path: string, extra: Partial<EmbeddedAddon> = {}): EmbeddedAddon {
  return {
    hash: createHash('sha256').update(`${pkg}/${path}`).digest('hex'),
    name: basename(path, '.node'),
    package: pkg,
    path,
    read: () => BYTES,
    size: 4096,
    ...extra,
  };
}

describe('findAddon', () => {
  it('should find an addon by the path it has in its package, wherever the bundle looked for it', () => {
    const addons = [embedded('pkg', 'build/Release/x.node')];

    // the executable's directory in a Node binary, and `/$bunfs/root` in a Bun one
    expect(findAddon('/opt/app/build/Release/x.node', undefined, addons)?.package).toBe('pkg');
    expect(findAddon('/$bunfs/root/build/Release/x.node', undefined, addons)?.package).toBe('pkg');
    expect(findAddon('C:\\Users\\a\\app\\build\\Release\\x.node', undefined, addons)?.package).toBe(
      'pkg'
    );
    expect(findAddon('build/Release/x.node', undefined, addons)?.package).toBe('pkg');
  });

  it('should not match a path that only ends with the same letters', () => {
    const addons = [embedded('pkg', 'x.node')];

    expect(findAddon('/opt/app/boxx.node', undefined, addons)).toBeUndefined();
    expect(findAddon('/opt/app/x.node', undefined, addons)?.package).toBe('pkg');
  });

  it('should resolve a relative request against the file that asked, and collapse dots', () => {
    const addons = [embedded('pkg', 'native/x.node')];

    expect(findAddon('./native/x.node', 'file:///opt/app/main.js', addons)?.package).toBe('pkg');
    expect(findAddon('../native/x.node', 'file:///opt/app/lib/main.js', addons)?.package).toBe(
      'pkg'
    );
    expect(findAddon('./other/x.node', 'file:///opt/app/main.js', addons)).toBeUndefined();
  });

  it('should prefer the longest path, so that a deeper one is not shadowed by a shorter', () => {
    const addons = [
      embedded('shallow', 'x.node'),
      embedded('deep', 'prebuilds/darwin-arm64/x.node'),
    ];

    expect(findAddon('/a/prebuilds/darwin-arm64/x.node', undefined, addons)?.package).toBe('deep');
    expect(findAddon('/a/x.node', undefined, addons)?.package).toBe('shallow');
  });

  it('should answer a request that names its package with that package, and not with a rival', () => {
    const addons = [
      embedded('pkg-a', 'build/Release/addon.node'),
      embedded('pkg-b', 'build/Release/addon.node'),
      embedded('@scope/pkg-c', 'build/Release/addon.node'),
    ];

    expect(findAddon('pkg-a/build/Release/addon.node', undefined, addons)?.package).toBe('pkg-a');
    expect(findAddon('@scope/pkg-c/build/Release/addon.node', undefined, addons)?.package).toBe(
      '@scope/pkg-c'
    );
    expect(
      findAddon('/x/node_modules/pkg-b/build/Release/addon.node', undefined, addons)?.package
    ).toBe('pkg-b');
    expect(
      findAddon(
        '/x/node_modules/.pnpm/pkg-a@1/node_modules/pkg-a/build/Release/addon.node',
        undefined,
        addons
      )?.package
    ).toBe('pkg-a');
  });

  it('should not answer a specifier for a package that is not embedded with another package', () => {
    const addons = [embedded('pkg-a', 'index.node')];

    expect(findAddon('not-embedded/index.node', undefined, addons)).toBeUndefined();
    expect(findAddon('pkg-a/index.node', undefined, addons)?.package).toBe('pkg-a');
  });

  it('should read a file: URL as a path', () => {
    const addons = [embedded('pkg-a', 'native/x.node')];

    expect(findAddon('file:///x/native/x.node', undefined, addons)).toBe(addons[0]);
  });

  it('should not read a node_modules no embedded package is named for as a package', () => {
    // a binary installed by npm runs from one, and its own computed paths run through it
    const addons = [embedded('pkg-a', 'native/x.node')];

    expect(findAddon('/usr/lib/node_modules/myapp/bin/native/x.node', undefined, addons)).toBe(
      addons[0]
    );
  });

  it('should refuse a request two different packages answer equally, rather than guess', () => {
    const addons = [
      embedded('one', 'build/Release/addon.node'),
      embedded('two', 'build/Release/addon.node'),
    ];

    expect(() => findAddon('/app/build/Release/addon.node', undefined, addons)).toThrow(
      /Cannot tell which native addon .* is: one\/build\/Release\/addon\.node, two\/build\/Release\/addon\.node/
    );
  });

  it('should not call the same file in two places ambiguous', () => {
    const same = { hash: 'abc' };
    const addons = [embedded('one', 'native/x.node', same), embedded('two', 'native/x.node', same)];

    expect(findAddon('/app/native/x.node', undefined, addons)).toBeDefined();
  });

  it('should find a package by its name when its main is the addon, and only then', () => {
    const addons = [
      embedded('@scope/pkg-darwin-arm64', 'pkg.node', { main: true }),
      embedded('other', 'other.node'),
    ];

    expect(findAddon('@scope/pkg-darwin-arm64', undefined, addons)?.path).toBe('pkg.node');
    expect(findAddon('other', undefined, addons)).toBeUndefined();
    expect(findAddon('left-pad', undefined, addons)).toBeUndefined();
  });

  it('should find nothing in a binary that carries nothing', () => {
    expect(findAddon('/a/x.node', undefined, [])).toBeUndefined();
  });
});

describe('requireAddon', () => {
  it('should answer as a missing module does when the binary does not carry the file', () => {
    embedAddons([]);

    let error: (Error & { code?: string }) | undefined;
    try {
      requireAddon('some-pkg', 'native/x.node');
    } catch (thrown) {
      error = thrown as Error;
    }

    // `code` is what a platform switch's `try` and a `require()`-in-a-`try` both read
    expect(error?.code).toBe('MODULE_NOT_FOUND');
    expect(error?.message).toContain("Cannot find module 'some-pkg/native/x.node'");
  });

  it('should load the copy of the version that asked, when two versions carry one path', () => {
    // which copy was chosen is which one is read: each refuses before anything is written
    const copy = (version: string) =>
      embedded('pkg', 'x.node', {
        hash: createHash('sha256').update(version).digest('hex'),
        read: () => {
          throw new Error(`read ${version}`);
        },
        version,
      });
    embedAddons([copy('1.4.0'), copy('1.7.0')]);
    try {
      expect(() => requireAddon('pkg', 'x.node', '1.7.0')).toThrow('read 1.7.0');
      expect(() => requireAddon('pkg', 'x.node', '1.4.0')).toThrow('read 1.4.0');
      // a module that names no version cannot be given either one
      expect(() => requireAddon('pkg', 'x.node')).toThrow(/carries it twice \(1\.4\.0, 1\.7\.0\)/);
    } finally {
      embedAddons([]);
    }
  });

  it('should not claim a package it was not given by the name it carries', () => {
    embedAddons([embedded('a', 'x.node')]);
    try {
      expect(() => requireAddon('b', 'x.node')).toThrow(/Cannot find module 'b\/x\.node'/);
    } finally {
      embedAddons([]);
    }
  });
});

describe('embeddedAddons', () => {
  it('should be what a Bun binary registered before it ran', () => {
    const list = [embedded('a', 'x.node')];

    embedAddons(list);
    try {
      expect(embeddedAddons()).toBe(list);
    } finally {
      embedAddons([]);
    }
  });

  it('should be nothing in a program that is not a packaged binary', () => {
    (globalThis as Record<symbol, unknown>)[Symbol.for('@ttylabs/sigil.addons')] = undefined;
    embedAddons([]);
    (globalThis as Record<symbol, unknown>)[Symbol.for('@ttylabs/sigil.addons')] = undefined;

    expect(embeddedAddons()).toEqual([]);
  });
});

/**
 * `node-gyp-build` and `bindings`, answering from the binary (SIG-1258): which of a package's
 * addons each picks, by their own rules, and that who asked is what decides.
 */
describe('gypBuild and bindingsFor', () => {
  const here = `${process.platform}-${process.arch}`;

  /** An addon whose bytes are the ones it says, which is what writing it checks. */
  function real(pkg: string, path: string, extra: Partial<EmbeddedAddon> = {}): EmbeddedAddon {
    return embedded(pkg, path, { hash: HASH, read: () => BYTES, size: BYTES.length, ...extra });
  }

  /** What the cache directory is, so that choosing a file writes it somewhere that is ours. */
  function cacheHere(): void {
    const dir = tempDir('sigil-addon-prebuilds-');
    vi.stubEnv('HOME', dir);
    vi.stubEnv('USERPROFILE', dir);
    vi.stubEnv('LOCALAPPDATA', dir);
    vi.stubEnv('XDG_CACHE_HOME', dir);
  }

  /** Which addon of the registry a call answered with, by its path in its package. */
  function chosen(file: string): string {
    return basename(file, '.node').replace(/-[0-9a-f]{16}$/, '');
  }

  afterEach(() => {
    embedAddons([]);
    vi.unstubAllEnvs();
  });

  it("should answer a package with its own addon and not another package's", () => {
    cacheHere();
    embedAddons([
      real('one', `prebuilds/${here}/one.node`),
      real('two', `prebuilds/${here}/two.node`),
    ]);

    expect(chosen(gypBuild('one').path('/anywhere'))).toBe('one');
    expect(chosen(gypBuild('two').path('/somewhere/else'))).toBe('two');
  });

  it('should say there is no native build, naming the package, when a package has none for this platform', () => {
    embedAddons([
      real('one', `prebuilds/${here}/one.node`),
      real('other', `prebuilds/${here === 'linux-x64' ? 'darwin-arm64' : 'linux-x64'}/other.node`),
    ]);

    expect(() => gypBuild('other')('/x')).toThrow(
      /^No native build was found for platform=.* arch=.* abi=.*\n {4}in: other, which carries prebuilds\/.*\n {4}loaded from: \/x\n$/
    );
    expect(() => gypBuild('nothing')('/x')).toThrow(/in: nothing, which carries no native addon/);
  });

  it('should prefer build/Release to a prebuild, and build/Debug after it, as node-gyp-build does', () => {
    cacheHere();
    embedAddons([
      real('p', `prebuilds/${here}/prebuilt.node`),
      real('p', 'build/Debug/debug.node'),
      real('p', 'build/Release/release.node'),
    ]);
    expect(chosen(gypBuild('p').path('.'))).toBe('release');

    embedAddons([
      real('p', `prebuilds/${here}/prebuilt.node`),
      real('p', 'build/Debug/debug.node'),
    ]);
    expect(chosen(gypBuild('p').path('.'))).toBe('debug');

    vi.stubEnv('PREBUILDS_ONLY', '1');
    expect(chosen(gypBuild('p').path('.'))).toBe('prebuilt');
  });

  it('should choose among prebuilds by their tags: the runtime and the ABI that fit, then the most', () => {
    cacheHere();
    const abi = process.versions.modules;
    const prebuilds = (...names: string[]): void =>
      embedAddons(names.map((name) => real('p', `prebuilds/${here}/${name}`)));

    // napi is for any ABI; an ABI that is not this one is not for this runtime
    prebuilds('node.abi1.node', 'node.napi.node');
    expect(chosen(gypBuild('p').path('.'))).toBe('node.napi');

    // an ABI that is this one is more specific than napi
    prebuilds('node.napi.node', `node.abi${abi}.node`);
    expect(chosen(gypBuild('p').path('.'))).toBe(`node.abi${abi}`);

    // a runtime that is not node is not for this one, and one with no tags is for any
    prebuilds('electron.napi.node', 'plain.node');
    expect(chosen(gypBuild('p').path('.'))).toBe('plain');

    // the C library
    prebuilds('node.napi.musl.node', 'node.napi.glibc.node');
    vi.stubEnv('LIBC', 'musl');
    expect(chosen(gypBuild('p').path('.'))).toBe('node.napi.musl');
  });

  it('should take a prebuilds directory for this platform and architecture, a single one before a universal one', () => {
    cacheHere();
    embedAddons([
      real(
        'p',
        `prebuilds/${process.platform}-${process.arch === 'arm64' ? 'x64+arm64' : 'arm64+x64'}/universal.node`
      ),
      real('p', `prebuilds/${here}/single.node`),
      real('p', 'prebuilds/someother-os/other.node'),
    ]);

    expect(chosen(gypBuild('p').path('.'))).toBe('single');
  });

  it('should read the directory the package passed only to choose between two of its own', () => {
    cacheHere();
    embedAddons([
      real('p', `prebuilds/${here}/top.node`),
      real('p', `native/prebuilds/${here}/inner.node`),
    ]);

    expect(chosen(gypBuild('p').path('/app/node_modules/p/native'))).toBe('inner');
    expect(chosen(gypBuild('p').path('/app/node_modules/p'))).toBe('top');
  });

  it('should give the same file for resolve() and path()', () => {
    cacheHere();
    embedAddons([real('p', `prebuilds/${here}/p.node`)]);
    const load = gypBuild('p');

    expect(load.resolve('.')).toBe(load.path('.'));
    expect(load.path('.')).toMatch(/p-[0-9a-f]{16}\.node$/);
  });

  it('should find the file bindings asks for by its name, with or without the extension', () => {
    cacheHere();
    embedAddons([
      real('p', 'build/Release/thing.node'),
      real('p', 'build/Release/other.node'),
      real('q', 'native/thing.node'),
    ]);

    const found = (name: string, id = 'p'): string =>
      bindingsFor(id)({ bindings: name, path: true }) as string;

    expect(basename(found('thing'))).toMatch(/^thing-/);
    expect(found('thing')).toBe(found('thing.node'));
    expect(basename(found('other'))).toMatch(/^other-/);
    // bindings looks only where it looks: a directory it does not try is not found, and nothing is
    // handed over from another package
    expect(() => found('thing', 'q')).toThrow(/Could not locate the bindings file/);
  });

  it('should try the directories in the order bindings does, and the shallowest module root first', () => {
    cacheHere();
    const first = (...addons: EmbeddedAddon[]): string => {
      embedAddons(addons);
      return chosen(bindingsFor('p')({ bindings: 'thing', path: true }) as string);
    };

    // `build/Release` is tried before `Release`, so reversing the list would answer the other
    expect(
      first(
        real('p', 'Release/thing.node', { name: 'release' }),
        real('p', 'build/Release/thing.node', { name: 'build-release' })
      )
    ).toBe('build-release');
    // a directory further down is another module's, and bindings does not look in it
    expect(
      first(
        real('p', 'deps/inner/build/thing.node', { name: 'inner' }),
        real('p', 'Release/thing.node', { name: 'root' })
      )
    ).toBe('root');
    // and a place it does not try is not found
    expect(() => first(real('p', 'lib/thing.node'))).toThrow(/Could not locate/);
  });

  it('should look in one directory, as node-gyp-build does, and not go on to one further down', () => {
    cacheHere();
    embedAddons([
      real('p', `prebuilds/${here}/electron.napi.node`),
      real('p', `test/fixtures/prebuilds/${here}/node.napi.node`),
    ]);

    expect(() => gypBuild('p')('/exe')).toThrow(/No native build was found/);
  });

  it('should refuse a package carried in two versions, whatever files each has', () => {
    embedAddons([
      real('p', 'build/Release/old.node', { version: '3.0.0' }),
      real('p', `prebuilds/${here}/node.napi.node`, { version: '4.0.0' }),
    ]);

    expect(() => gypBuild('p')('.')).toThrow(/Cannot tell which copy of p .*\(3\.0\.0, 4\.0\.0\)/);

    // one version, several files, is the ordinary case
    embedAddons([
      real('p', `prebuilds/${here}/node.napi.node`, { version: '4.0.0' }),
      real('p', `prebuilds/${here}/node.abi1.node`, { version: '4.0.0' }),
    ]);
    cacheHere();
    expect(chosen(gypBuild('p').path('.'))).toBe('node.napi');
  });

  it('should answer each version of a package carried twice with its own files', () => {
    cacheHere();
    embedAddons([
      real('p', 'build/Release/old.node', { version: '3.0.0' }),
      real('p', `prebuilds/${here}/node.napi.node`, { version: '4.0.0' }),
    ]);

    // the module made for each importer names its version, so neither sees the other's
    expect(chosen(gypBuild('p', '3.0.0').path('.'))).toBe('old');
    expect(chosen(gypBuild('p', '4.0.0').path('.'))).toBe('node.napi');

    embedAddons([
      real('p', 'build/Release/p.node', { version: '1.0.0' }),
      real('p', 'build/Release/p.node', { hash: 'f'.repeat(64), version: '2.0.0' }),
    ]);
    expect(() => bindingsFor('p')('p')).toThrow(
      /Cannot tell which copy of p .*\(1\.0\.0, 2\.0\.0\)/
    );
    expect(chosen(bindingsFor('p', '1.0.0')({ bindings: 'p', path: true }) as string)).toBe('p');
    // the other copy's bytes are not the ones it says, which writing it checks: it was the one read
    expect(() => bindingsFor('p', '2.0.0')({ bindings: 'p', path: true })).toThrow();
  });

  it('should read the longest directory the package named, and one with a trailing separator', () => {
    cacheHere();
    embedAddons([
      real('p', `native/prebuilds/${here}/electron.napi.node`),
      real('p', `x/native/prebuilds/${here}/node.napi.node`),
      real('p', 'build/Release/root.node', { name: 'root' }),
    ]);

    expect(chosen(gypBuild('p').path('/exe/x/native'))).toBe('node.napi');
    expect(chosen(gypBuild('p').path('/exe/x/native/'))).toBe('node.napi');
  });

  it('should refuse two copies of a package that carry one file with different contents', () => {
    embedAddons([
      real('p', `prebuilds/${here}/p.node`),
      real('p', `prebuilds/${here}/p.node`, { hash: 'f'.repeat(64) }),
    ]);

    expect(() => gypBuild('p')('.')).toThrow(/Cannot tell which copy of p asked for prebuilds\//);
    embedAddons([
      real('p', 'build/Release/p.node'),
      real('p', 'build/Release/p.node', { hash: 'f'.repeat(64) }),
    ]);
    expect(() => bindingsFor('p')('p')).toThrow(/Cannot tell which copy of p/);
  });

  it('should name what it tried, and what the program carries, when bindings has nothing', () => {
    embedAddons([real('p', 'native/x.node')]);

    try {
      bindingsFor('p')('x');
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toMatch(
        /^Could not locate the bindings file\. Tried:\n → p\/build\/x\.node\n/
      );
      expect((error as Error).message).toContain('This program carries: native/x.node');
      expect((error as { tries: string[] }).tries[0]).toBe('p/build/x.node');
    }
    expect(() => bindingsFor('other')('x')).toThrow(/carries: no native addon/);
  });
});
