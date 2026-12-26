import { parseTarget, type Target } from '../src/build/compile.ts';
import {
  addonsFor,
  assertPlatformPackages,
  bunPrelude,
  dependencyTree,
  embedsFor,
  nodeAssets,
  packageFits,
  uncarriedPackages,
} from '../src/build/native-packages.ts';
import { tempDir } from './temp.js';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Which native addons a binary for a target carries, read from the dependency tree (SIG-1258).
 * Everything here is a directory of fake packages written for the test, so it says nothing about
 * what is installed on the machine and runs everywhere.
 */

const darwin = parseTarget('darwin-arm64');
const linux = parseTarget('linux-x64');
const windows = parseTarget('windows-x64');

/** A Mach-O header for arm64, which is what `binaryKind()` reads as darwin-arm64. */
function machO(): Buffer {
  const bytes = Buffer.alloc(128);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(0x0100000c, 4);
  return bytes;
}

/** An ELF header for x64 Linux, with no libc named. */
function elf(): Buffer {
  const bytes = Buffer.alloc(128);
  bytes.writeUInt32BE(0x7f454c46, 0);
  bytes[4] = 2;
  bytes[5] = 1;
  bytes.writeUInt16LE(0x3e, 18);
  return bytes;
}

/** Writes a package under `<root>/node_modules/<name>`, and returns its directory. */
function pkg(
  root: string,
  name: string,
  manifest: Record<string, unknown>,
  files: Record<string, Buffer | string> = {}
): string {
  const dir = join(root, 'node_modules', ...name.split('/'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3', ...manifest }));

  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  }

  return dir;
}

/** An app whose manifest is `manifest`. */
function app(manifest: Record<string, unknown>): string {
  const root = tempDir('sigil-native-');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'the-app', ...manifest }));
  return root;
}

describe('whether a package is for a target', () => {
  it('should say yes to a package that names no platform', () => {
    expect(packageFits({}, darwin, undefined)).toBe(true);
    expect(packageFits({ cpu: [], os: [] }, linux, 'glibc')).toBe(true);
  });

  it('should read os, cpu and libc, and need all of them', () => {
    const fields = { cpu: ['x64'], libc: ['glibc'], os: ['linux'] };

    expect(packageFits(fields, linux, 'glibc')).toBe(true);
    expect(packageFits(fields, linux, 'musl')).toBe(false);
    expect(packageFits(fields, parseTarget('linux-arm64'), 'glibc')).toBe(false);
    expect(packageFits(fields, darwin, undefined)).toBe(false);
  });

  it('should spell Windows as npm does', () => {
    expect(packageFits({ os: ['win32'] }, windows, undefined)).toBe(true);
    expect(packageFits({ os: ['windows'] }, windows, undefined)).toBe(false);
  });

  it('should read a name with a bang as a deny list', () => {
    expect(packageFits({ os: ['!win32'] }, windows, undefined)).toBe(false);
    expect(packageFits({ os: ['!win32'] }, linux, 'glibc')).toBe(true);
  });

  it('should not ask a libc of a target that has none', () => {
    expect(packageFits({ libc: ['musl'] }, darwin, undefined)).toBe(true);
  });
});

describe('the dependency tree', () => {
  it('should follow dependencies and optionalDependencies, and never devDependencies', () => {
    const root = app({
      dependencies: { regular: '1.0.0' },
      devDependencies: { dev: '1.0.0' },
      optionalDependencies: { optional: '1.0.0' },
    });
    pkg(root, 'regular', {});
    pkg(root, 'optional', {});
    pkg(root, 'dev', {});

    expect(dependencyTree(root).map((one) => one.name)).toEqual(['regular', 'optional']);
  });

  it('should treat a dependency of a dependency, and an optional one of an optional one, alike', () => {
    const root = app({ dependencies: { outer: '1.0.0' } });
    pkg(root, 'outer', { optionalDependencies: { 'outer-darwin': '1.0.0' } });
    pkg(root, 'outer-darwin', { os: ['darwin'] });

    const names = dependencyTree(root).map((one) => one.name);
    expect(names).toEqual(['outer', 'outer-darwin']);
  });

  it('should not follow the devDependencies of a package, which is where a package lists the bundler it builds itself with', () => {
    const root = app({ dependencies: { bundled: '1.0.0' } });
    pkg(root, 'bundled', {
      devDependencies: { rolldown: '1.0.0' },
      optionalDependencies: { 'bundled-linux-x64': '1.0.0', 'bundled-darwin-arm64': '1.0.0' },
    });
    pkg(root, 'rolldown', {});
    pkg(root, 'bundled-darwin-arm64', { cpu: ['arm64'], os: ['darwin'] });

    expect(dependencyTree(root).map((one) => one.name)).toEqual([
      'bundled',
      'bundled-darwin-arm64',
    ]);
  });

  it('should say which optional dependencies are not installed, as a package manager leaves them', () => {
    const root = app({ dependencies: { picker: '1.0.0' } });
    pkg(root, 'picker', {
      optionalDependencies: { 'picker-darwin-arm64': '1.0.0', 'picker-linux-x64-gnu': '1.0.0' },
    });
    pkg(root, 'picker-darwin-arm64', { cpu: ['arm64'], os: ['darwin'] });

    const picker = dependencyTree(root).find((one) => one.name === 'picker');
    expect([...picker!.optional].map(([name, one]) => [name, one?.name])).toEqual([
      ['picker-darwin-arm64', 'picker-darwin-arm64'],
      ['picker-linux-x64-gnu', undefined],
    ]);
  });

  it('should find a package beside its dependent, as pnpm lays them out', () => {
    const root = app({ dependencies: { linked: '1.0.0' } });
    const store = join(root, 'node_modules', '.pnpm', 'linked@1.0.0', 'node_modules');
    mkdirSync(join(store, 'linked'), { recursive: true });
    mkdirSync(join(store, 'dep'), { recursive: true });
    writeFileSync(
      join(store, 'linked', 'package.json'),
      JSON.stringify({ dependencies: { dep: '1.0.0' }, name: 'linked', version: '1.0.0' })
    );
    writeFileSync(join(store, 'dep', 'package.json'), '{"name":"dep","version":"1.0.0"}');
    symlinkSync(join(store, 'linked'), join(root, 'node_modules', 'linked'), 'junction');

    const tree = dependencyTree(root);
    expect(tree.map((one) => one.name)).toEqual(['linked', 'dep']);
    expect(tree[0]!.dir).toBe(tree[0]!.dir.replace(/\/+$/, ''));
    expect(tree[0]!.dir).toContain('.pnpm');
  });

  it('should read a cycle once', () => {
    const root = app({ dependencies: { one: '1.0.0' } });
    pkg(root, 'one', { dependencies: { two: '1.0.0' } });
    pkg(root, 'two', { dependencies: { one: '1.0.0' } });

    expect(dependencyTree(root).map((one) => one.name)).toEqual(['one', 'two']);
  });

  it('should start from the packages a bundle took code from as well as the manifest', () => {
    const root = app({ dependencies: {} });
    const loader = pkg(root, 'phantom', {});

    expect(dependencyTree(root).map((one) => one.name)).toEqual([]);
    expect(dependencyTree(root, [loader]).map((one) => one.name)).toEqual(['phantom']);
  });

  it('should read an app with no manifest as having no tree', () => {
    expect(dependencyTree(tempDir('sigil-native-empty-'))).toEqual([]);
  });
});

describe('the addons a target carries', () => {
  it('should carry every .node file of a package that is for the target, wherever it is in it', () => {
    const root = app({ dependencies: { many: '1.0.0' } });
    pkg(
      root,
      'many',
      { main: 'index.js' },
      {
        'build/Release/a.node': 'a',
        'native/b.node': 'b',
        'prebuilds/c.node': 'c',
        'index.js': '',
        'node_modules/nested/n.node': 'nested',
      }
    );

    const found = addonsFor(dependencyTree(root), darwin, undefined);
    expect(found.map((one) => `${one.package}/${one.path}`)).toEqual([
      'many/build/Release/a.node',
      'many/native/b.node',
      'many/prebuilds/c.node',
    ]);
  });

  it('should follow a symlinked folder, inside the package or out of it (SIG-1483)', () => {
    const root = app({ dependencies: { many: '1.0.0' } });
    const dir = pkg(root, 'many', {}, { 'real/a.node': 'a' });
    const store = tempDir('sigil-native-store-');
    writeFileSync(join(store, 'b.node'), 'b');
    // junctions on Windows, which need no permission to make
    symlinkSync(join(dir, 'real'), join(dir, 'inside'), 'junction');
    symlinkSync(store, join(dir, 'outside'), 'junction');

    const found = addonsFor(dependencyTree(root), darwin, undefined);
    // each under the path the package's own loader asks for
    expect(found.map((one) => one.path)).toEqual([
      'inside/a.node',
      'outside/b.node',
      'real/a.node',
    ]);
  });

  it('should not go round a link loop, nor into a `node_modules`, nor stop at a broken link (SIG-1483)', () => {
    const root = app({ dependencies: { loops: '1.0.0' } });
    const dir = pkg(root, 'loops', {}, { 'one/a.node': 'a', 'two/b.node': 'b' });
    symlinkSync(dir, join(dir, 'self'), 'junction');
    symlinkSync(join(root, 'node_modules'), join(dir, 'up'), 'junction');
    symlinkSync(root, join(dir, 'above'), 'junction');
    symlinkSync(join(dir, 'two'), join(dir, 'one', 'two'), 'junction');
    symlinkSync(join(dir, 'one'), join(dir, 'two', 'one'), 'junction');
    symlinkSync(join(dir, 'gone'), join(dir, 'gone.node'), 'junction');
    const other = tempDir('sigil-native-other-');
    mkdirSync(join(other, 'node_modules'));
    writeFileSync(join(other, 'node_modules', 'n.node'), 'n');
    symlinkSync(join(other, 'node_modules'), join(dir, 'deps'), 'junction');

    const found = addonsFor(dependencyTree(root), darwin, undefined);
    expect(found.map((one) => one.path)).toEqual([
      'one/a.node',
      'one/two/b.node',
      'two/b.node',
      'two/one/a.node',
    ]);
  });

  it('should carry only the addons of the packages whose manifests match the target', () => {
    const root = app({
      dependencies: { picker: '1.0.0' },
      optionalDependencies: {},
    });
    pkg(root, 'picker', {
      optionalDependencies: {
        'picker-darwin-arm64': '1.0.0',
        'picker-linux-x64-gnu': '1.0.0',
        'picker-linux-x64-musl': '1.0.0',
      },
    });
    pkg(
      root,
      'picker-darwin-arm64',
      { cpu: ['arm64'], main: 'p.darwin-arm64.node', os: ['darwin'] },
      { 'p.darwin-arm64.node': 'darwin' }
    );
    pkg(
      root,
      'picker-linux-x64-gnu',
      { cpu: ['x64'], libc: ['glibc'], os: ['linux'] },
      { 'p.linux-x64-gnu.node': 'gnu' }
    );
    pkg(
      root,
      'picker-linux-x64-musl',
      { cpu: ['x64'], libc: ['musl'], os: ['linux'] },
      { 'p.linux-x64-musl.node': 'musl' }
    );
    const tree = dependencyTree(root);

    expect(addonsFor(tree, darwin, undefined).map((one) => one.package)).toEqual([
      'picker-darwin-arm64',
    ]);
    expect(addonsFor(tree, linux, 'glibc').map((one) => one.package)).toEqual([
      'picker-linux-x64-gnu',
    ]);
    expect(addonsFor(tree, linux, 'musl').map((one) => one.package)).toEqual([
      'picker-linux-x64-musl',
    ]);
    expect(addonsFor(tree, windows, undefined)).toEqual([]);
  });

  it("should say which file is a package's main, so that a require of its name is answered", () => {
    const root = app({ dependencies: { solo: '1.0.0' } });
    pkg(root, 'solo', { main: './solo.node' }, { 'solo.node': 'x', 'other.node': 'y' });

    const found = addonsFor(dependencyTree(root), darwin, undefined);
    expect(found.map((one) => [one.path, one.main])).toEqual([
      ['other.node', false],
      ['solo.node', true],
    ]);
  });

  it("should hold a file to the target by its own header, for a package that ships every platform's", () => {
    const root = app({ dependencies: { fat: '1.0.0' } });
    pkg(
      root,
      'fat',
      {},
      { 'prebuilds/darwin-arm64/f.node': machO(), 'prebuilds/linux-x64/f.node': elf() }
    );
    const tree = dependencyTree(root);

    expect(addonsFor(tree, darwin, undefined).map((one) => one.path)).toEqual([
      'prebuilds/darwin-arm64/f.node',
    ]);
    expect(addonsFor(tree, linux, 'glibc').map((one) => one.path)).toEqual([
      'prebuilds/linux-x64/f.node',
    ]);
  });

  it('should not hold a file whose header says nothing against a target', () => {
    const root = app({ dependencies: { vague: '1.0.0' } });
    pkg(root, 'vague', {}, { 'v.node': 'not a header at all' });

    expect(addonsFor(dependencyTree(root), linux, 'glibc')).toHaveLength(1);
  });
});

describe('the platform package a target needs', () => {
  /** An app with a package that picks among platform packages, and the ones that are installed. */
  function picker(installed: string[], more: Record<string, string> = {}) {
    const root = app({ dependencies: { picker: '1.0.0' } });
    const dir = pkg(root, 'picker', {
      optionalDependencies: {
        'picker-darwin-arm64': '1.0.0',
        'picker-linux-x64-gnu': '1.0.0',
        'picker-win32-x64-msvc': '1.0.0',
        ...more,
      },
    });

    for (const name of installed) {
      const [, platform, arch] = /^picker-(\w+)-(\w+)/.exec(name)!;
      pkg(root, name, { cpu: [arch], os: [platform] }, { 'p.node': name });
    }

    const tree = dependencyTree(root);
    return { inlined: new Set([tree.find((one) => one.name === 'picker')!.dir]), root, tree, dir };
  }

  it('should refuse a target none of the installed platform packages is for, naming both', () => {
    const { inlined, tree } = picker(['picker-darwin-arm64']);

    expect(() => assertPlatformPackages(tree, inlined, linux, 'glibc')).toThrow(
      /Cannot package for linux-x64 \(glibc\): picker loads a native addon for the platform it runs on.*\(installed: picker-darwin-arm64\)\. The one for linux-x64 is picker-linux-x64-gnu, and it is not installed\./s
    );
  });

  it('should say how to install it, for pnpm and for npm, with the target filled in', () => {
    const { inlined, tree } = picker(['picker-darwin-arm64']);

    expect(() => assertPlatformPackages(tree, inlined, linux, 'glibc')).toThrow(
      /supportedArchitectures: \{ os: \["linux"\], cpu: \["x64"\], libc: \["glibc"\] \}.*npm install --os=linux --cpu=x64 --libc=glibc.*not downloaded/s
    );
    expect(() => assertPlatformPackages(tree, inlined, windows, undefined)).toThrow(
      /os: \["win32"\], cpu: \["x64"\] \}.*--os=win32 --cpu=x64`/s
    );
  });

  it('should accept a target one of the installed platform packages is for', () => {
    const { inlined, tree } = picker(['picker-darwin-arm64', 'picker-linux-x64-gnu']);

    expect(assertPlatformPackages(tree, inlined, linux, 'glibc')).toEqual([]);
    expect(assertPlatformPackages(tree, inlined, darwin, undefined)).toEqual([]);
  });

  it('should refuse a target when no platform package is installed at all, by their names', () => {
    // an install that skipped the optional dependencies, which is the common way to meet this
    const { inlined, tree } = picker([]);

    expect(() => assertPlatformPackages(tree, inlined, linux, 'glibc')).toThrow(
      /Cannot package for linux-x64 \(glibc\): picker loads a native addon for the platform it runs on, and none of its platform packages is installed\. The one for linux-x64 is picker-linux-x64-gnu, and it is not installed\..*supportedArchitectures/s
    );
  });

  it('should not read an optional dependency that names no platform as a platform package', () => {
    const { inlined, tree } = picker([], { 'picker-extra-x64': '1.0.0' });

    expect(() => assertPlatformPackages(tree, inlined, linux, 'glibc')).toThrow(
      /picker-linux-x64-gnu/
    );
    const root = app({ dependencies: { plain: '1.0.0' } });
    pkg(root, 'plain', { optionalDependencies: { 'extra-x64': '1.0.0' } });
    const only = dependencyTree(root);

    expect(assertPlatformPackages(only, new Set([only[0]!.dir]), linux, 'glibc')).toEqual([]);
  });

  it('should refuse a picker whose platform packages are named under a scope', () => {
    const root = app({ dependencies: { host: '1.0.0' } });
    pkg(root, 'host', {
      optionalDependencies: {
        '@lib/darwin-arm64': '1.0.0',
        '@lib/linux-x64-gnu': '1.0.0',
        '@lib/win32-x64-msvc': '1.0.0',
      },
    });
    const tree = () => dependencyTree(root);
    const inlined = (): Set<string> => new Set([tree().find((one) => one.name === 'host')!.dir]);

    // none installed
    expect(() => assertPlatformPackages(tree(), inlined(), linux, 'glibc')).toThrow(
      /@lib\/linux-x64-gnu, and it is not installed/
    );

    // one installed, for another platform, which is the ordinary state on a Mac
    pkg(root, '@lib/darwin-arm64', { cpu: ['arm64'], os: ['darwin'] }, { 'l.node': machO() });
    expect(() => assertPlatformPackages(tree(), inlined(), linux, 'glibc')).toThrow(
      /\(installed: @lib\/darwin-arm64\)\. The one for linux-x64 is @lib\/linux-x64-gnu/
    );
  });

  it('should not read two optional dependencies that merely hold a platform word as platform packages', () => {
    const root = app({ dependencies: { host: '1.0.0' } });
    pkg(root, 'host', {
      optionalDependencies: { 'foo-linux-utils': '1', 'bar-android-tools': '1' },
    });
    const tree = dependencyTree(root);

    expect(assertPlatformPackages(tree, new Set([tree[0]!.dir]), linux, 'glibc')).toEqual([]);
  });

  it('should count an installed platform package that has no os or cpu field as one that fits', () => {
    const root = app({ dependencies: { host: '1.0.0' } });
    pkg(root, 'host', {
      optionalDependencies: { 'host-darwin-arm64': '1', 'host-linux-x64-gnu': '1' },
    });
    pkg(root, 'host-darwin-arm64', { os: ['darwin'] }, { 'a.node': machO() });
    pkg(root, 'host-linux-x64-gnu', {}, { 'b.node': elf() });
    const tree = dependencyTree(root);

    expect(assertPlatformPackages(tree, new Set([tree[0]!.dir]), linux, 'glibc')).toEqual([]);
  });

  it('should not ask a package whose code is not in the bundle', () => {
    const { tree } = picker(['picker-darwin-arm64']);

    expect(assertPlatformPackages(tree, new Set(), linux, 'glibc')).toEqual([]);
  });

  it('should only note a package with one optional dependency, as chokidar has fsevents', () => {
    const root = app({ dependencies: { watcher: '1.0.0' } });
    pkg(root, 'watcher', { optionalDependencies: { fsevents: '1.0.0' } });
    pkg(root, 'fsevents', { os: ['darwin'] }, { 'fsevents.node': 'f' });
    const tree = dependencyTree(root);
    const inlined = new Set([tree[0]!.dir]);

    const notes = assertPlatformPackages(tree, inlined, linux, 'glibc');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/watcher lists fsevents as an optional dependency.*not for linux-x64/);
  });

  it('should only note fsevents when the package lists a plain optional dependency beside it', () => {
    const root = app({ dependencies: { watcher: '1.0.0' } });
    pkg(root, 'watcher', { optionalDependencies: { fsevents: '1.0.0', 'pure-js-extra': '1.0.0' } });
    pkg(root, 'fsevents', { os: ['darwin'] }, { 'fsevents.node': 'f' });
    pkg(root, 'pure-js-extra', {});
    const tree = dependencyTree(root);

    const notes = assertPlatformPackages(tree, new Set([tree[0]!.dir]), linux, 'glibc');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/watcher lists fsevents as an optional dependency/);
  });

  it('should not touch a package whose optional dependencies name no platform', () => {
    const root = app({ dependencies: { plain: '1.0.0' } });
    pkg(root, 'plain', { optionalDependencies: { extra: '1.0.0', other: '1.0.0' } });
    pkg(root, 'extra', {});
    const tree = dependencyTree(root);

    expect(assertPlatformPackages(tree, new Set([tree[0]!.dir]), linux, 'glibc')).toEqual([]);
  });
});

describe('a package that fits a target and holds nothing for it', () => {
  it('should say so for a package whose only addon is for another platform', () => {
    const root = app({ dependencies: { gyp: '1.0.0' } });
    pkg(root, 'gyp', {}, { 'build/Release/gyp.node': machO() });
    const tree = dependencyTree(root);
    const inlined = new Set([tree[0]!.dir]);

    expect(
      uncarriedPackages(tree, inlined, addonsFor(tree, darwin, undefined), darwin, undefined)
    ).toEqual([]);
    const notes = uncarriedPackages(tree, inlined, addonsFor(tree, linux, 'glibc'), linux, 'glibc');

    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(
      /^gyp holds a native addon, and none is for linux-x64 \(glibc\): build\/Release\/gyp\.node\./
    );
  });

  it('should leave a package its manifest excludes, and one the bundle does not use, unmentioned', () => {
    const root = app({ dependencies: { mac: '1.0.0', idle: '1.0.0' } });
    pkg(root, 'mac', { os: ['darwin'] }, { 'm.node': machO() });
    pkg(root, 'idle', {}, { 'i.node': machO() });
    const tree = dependencyTree(root);
    const mac = tree.find((one) => one.name === 'mac')!;

    expect(
      uncarriedPackages(tree, new Set([mac.dir]), addonsFor(tree, linux, 'glibc'), linux, 'glibc')
    ).toEqual([]);
  });
});

describe('what a binary is told to carry', () => {
  /** An embed for a package, as the build makes one. */
  function embeds(target: Target) {
    const root = app({ dependencies: { a: '1.0.0', b: '1.0.0' } });
    pkg(root, 'a', {}, { 'native/x.node': 'one' });
    pkg(root, 'b', { os: ['linux'] }, { 'prebuilds/y.node': 'two' });
    const tree = dependencyTree(root);

    return embedsFor(addonsFor(tree, target, 'glibc'), [], tree, target, 'glibc');
  }

  it('should name each addon by what it is and its hash, and read it back by that name', () => {
    const one = embeds(darwin);

    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ name: 'x', package: 'a', path: 'native/x.node', size: 3 });
    expect(one[0]!.asset).toMatch(/^addons\/x-[0-9a-f]{16}\.node$/);

    const { assets, manifest } = nodeAssets(one);
    expect(Object.keys(assets)).toEqual([one[0]!.asset]);
    expect(JSON.parse(manifest)).toEqual([
      expect.objectContaining({ asset: one[0]!.asset, package: 'a', path: 'native/x.node' }),
    ]);
  });

  it("should carry each target's own and no other", () => {
    expect(embeds(linux).map((one) => one.package)).toEqual(['a', 'b']);
    expect(embeds(darwin).map((one) => one.package)).toEqual(['a']);
  });

  it('should leave out an addon the bundle reached whose package is for another platform', () => {
    const root = app({ dependencies: { c: '1.0.0' } });
    const dir = pkg(root, 'c', { os: ['linux'] }, { 'c.node': 'c' });
    const tree = dependencyTree(root);
    const reached = {
      arches: [],
      dependents: [],
      file: join(dir, 'c.node'),
      hash: 'x',
      importers: [],
      key: 'k',
      name: 'c',
      package: 'c',
      path: 'c.node',
      platform: undefined,
      size: 1,
      version: '1.0.0',
    };

    expect(embedsFor([], [reached], tree, darwin, undefined)).toEqual([]);
    expect(embedsFor([], [reached], tree, linux, 'glibc').map((one) => one.path)).toEqual([
      'c.node',
    ]);
  });

  it('should record a reached addon outside the tree at the version its module asks for', () => {
    // the app's own `.node`, say: the app is not one of the tree's packages
    const root = app({});
    const own = join(root, 'native');
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, 'own.node'), 'own');
    const reached = {
      arches: [],
      dependents: [],
      file: join(own, 'own.node'),
      hash: 'x',
      importers: [],
      key: 'k',
      name: 'own',
      package: 'the-app',
      path: 'native/own.node',
      platform: undefined,
      size: 3,
      version: '2.3.4',
    };

    expect(
      embedsFor([], [reached], dependencyTree(root), darwin, undefined).map((one) => one.version)
    ).toEqual(['2.3.4']);
  });

  it('should leave out an addon the bundle reached whose own header is for another platform', () => {
    // a package that names no platform and ships every one's build beside each other
    const root = app({ dependencies: { d: '1.0.0' } });
    const dir = pkg(root, 'd', {}, { 'x.darwin-arm64.node': 'mac', 'x.linux-x64-gnu.node': 'lin' });
    const tree = dependencyTree(root);
    const reached = (path: string, platform: 'darwin' | 'linux', arch: string) => ({
      arches: [arch],
      dependents: [],
      file: join(dir, path),
      hash: path,
      importers: [],
      key: path,
      libc: platform === 'linux' ? ('glibc' as const) : undefined,
      name: path,
      package: 'd',
      path,
      platform,
      size: 3,
      version: '1.0.0',
    });
    const both = [
      reached('x.darwin-arm64.node', 'darwin', 'arm64'),
      reached('x.linux-x64-gnu.node', 'linux', 'x64'),
    ];

    expect(embedsFor([], both, tree, darwin, undefined).map((one) => one.path)).toEqual([
      'x.darwin-arm64.node',
    ]);
    expect(embedsFor([], both, tree, linux, 'glibc').map((one) => one.path)).toEqual([
      'x.linux-x64-gnu.node',
    ]);
  });

  it('should write a Bun prelude that imports each file and registers the list before the bundle', () => {
    const prelude = bunPrelude(embeds(darwin));

    expect(prelude).toMatch(/^import \{ readFileSync \} from 'node:fs';/);
    expect(prelude).toMatch(/import file0 from ".*x\.node" with \{ type: 'file' \};/);
    expect(prelude).toContain('globalThis[Symbol.for("@ttylabs/sigil.addons")] = [');
    expect(prelude).toContain(
      'package: "a", path: "native/x.node", read: () => readFileSync(file0)'
    );
  });
});
