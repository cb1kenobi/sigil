import {
  embedAddons,
  embeddedAddons,
  extractAddon,
  findAddon,
  loadAddon,
  requireAddon,
  type EmbeddedAddon,
} from '../src/internal/addon.js';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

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
