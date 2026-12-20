import { validateResult } from '../../lib/results.mjs';
import { declaredVersions, run } from './index.mjs';
import {
  installStack,
  measureTree,
  mismatches,
  packPackage,
  packedBytes,
  scratchDirectory,
  sizeByPart,
} from './measure.mjs';
import { publicSubpaths, scenarios, stacks } from './stacks.mjs';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const stacksDir = join(here, 'stacks');

/** @param {string} file */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** @type {{ remove: () => void }[]} */
const scratches = [];
afterEach(() => {
  for (const scratch of scratches.splice(0)) {
    scratch.remove();
  }
});

function scratch() {
  const made = scratchDirectory('sigil-bench-footprint-test-');
  scratches.push(made);
  return made.dir;
}

/**
 * Writes a package into an install, with the files given.
 *
 * @param {string} dir - The directory that has the `node_modules`.
 * @param {string} where - `node_modules/a`, or `node_modules/a/node_modules/b`.
 * @param {Record<string, unknown>} manifest
 * @param {Record<string, string>} [files] - Path under the package to contents.
 */
function put(dir, where, manifest, files = {}) {
  const root = join(dir, ...where.split('/'));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(root, ...path.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(root, ...path.split('/')), contents);
  }
}

describe('the committed stacks', () => {
  const dirs = readdirSync(stacksDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  it('should be every directory a stack names, and no other', () => {
    expect(dirs).toStrictEqual(
      stacks.flatMap((stack) => (stack.source === undefined ? [] : [stack.source])).sort()
    );
  });

  it.each(dirs)('should pin %s exactly, and have a lockfile that says the same', (dir) => {
    const manifest = readJson(join(stacksDir, dir, 'package.json'));
    const lock = readJson(join(stacksDir, dir, 'package-lock.json'));

    for (const [name, version] of Object.entries(manifest.dependencies)) {
      expect(version, `${dir}: ${name}`).toMatch(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/);
      expect(lock.packages[`node_modules/${name}`]?.version, `${dir}: ${name} in the lock`).toBe(
        version
      );
    }
    expect(lock.packages[''].dependencies).toStrictEqual(manifest.dependencies);
    expect(manifest.devDependencies).toBeUndefined();
  });

  it('should ask for every registry version the toolchain and its workspace packages ask for', () => {
    // the toolchain and the workspace packages it depends on are installed from their
    // tarballs over this lockfile, so a version one of them moved to would otherwise leave a
    // second copy in the tree, and a dependency added to one would be installed unlocked
    const tarballs = ['cli', 'mcp', 'pty', 'screenshot'].map((name) =>
      readJson(join(repository, 'packages', name, 'package.json'))
    );
    const asked = Object.fromEntries(
      tarballs
        .flatMap((manifest) => Object.entries(manifest.dependencies ?? {}))
        .filter(([, version]) => !version.startsWith('workspace:'))
    );
    // and every workspace package the toolchain depends on is one the stack packs
    const workspace = Object.entries(tarballs[0].dependencies)
      .filter(([, version]) => version.startsWith('workspace:'))
      .map(([name]) => name.replace('@ttylabs/', ''))
      .sort();

    expect(declaredVersions('toolchain')).toStrictEqual(asked);
    expect(stacks.find((stack) => stack.id === 'toolchain')?.tarballs).toStrictEqual([
      'cli',
      ...workspace,
    ]);
  });

  it('should not name a package outside the benchmarks directory in the root manifest', () => {
    const root = readJson(join(repository, 'package.json'));
    const asked = new Set([
      ...Object.keys(root.dependencies ?? {}),
      ...Object.keys(root.devDependencies ?? {}),
    ]);

    for (const dir of dirs) {
      for (const name of Object.keys(declaredVersions(dir))) {
        expect(asked.has(name), `${name} is in the root manifest`).toBe(false);
      }
    }
  });
});

describe('the scenarios', () => {
  /** @param {string} specifier */
  function packageOf(specifier) {
    const [first, second] = specifier.split('/');
    return first.startsWith('@') ? `${first}/${second}` : first;
  }

  it('should install only stacks that exist, and import something from each', () => {
    const ids = new Set(stacks.map((stack) => stack.id));

    for (const scenario of scenarios) {
      for (const contender of scenario.contenders) {
        expect(ids.has(contender.stack), `${scenario.name}: ${contender.name}`).toBe(true);
        expect(contender.entries.length > 0 || contender.command !== undefined).toBe(true);
      }
    }
  });

  it('should import every package a competing stack installs, and nothing it does not', () => {
    // the equivalence of this suite: a stack that installed seven packages and imported
    // one would be measured as a stack of seven and timed as a stack of one
    for (const scenario of scenarios) {
      for (const contender of scenario.contenders) {
        const stack = stacks.find((candidate) => candidate.id === contender.stack);
        if (stack?.source === undefined || contender.command !== undefined) {
          continue;
        }
        const imported = new Set(contender.entries.map(packageOf));

        expect([...imported].sort(), `${scenario.name}: ${contender.name}`).toStrictEqual(
          Object.keys(declaredVersions(stack.source)).sort()
        );
      }
    }
  });

  it('should import only subpaths the built package exports', () => {
    const { exports } = readJson(join(repository, 'packages', 'sigil', 'package.json'));

    for (const contender of scenarios.flatMap((scenario) => scenario.contenders)) {
      if (contender.stack !== 'sigil') {
        continue;
      }
      for (const entry of contender.entries) {
        const subpath =
          entry === '@ttylabs/sigil' ? '.' : `.${entry.slice('@ttylabs/sigil'.length)}`;
        expect(Object.keys(exports), entry).toContain(subpath);
      }
    }
  });

  it('should leave out the per-component and internal subpaths and nothing else', () => {
    expect(
      publicSubpaths({
        '.': {},
        './ansi': {},
        './components': {},
        './components/spinner': {},
        './internal/addon': {},
        './package.json': './package.json',
      })
    ).toStrictEqual(['.', './ansi', './components']);
  });
});

describe('measureTree', () => {
  it('should count packages, files and bytes by kind, nested copies and scopes included', () => {
    const dir = scratch();
    put(
      dir,
      'node_modules/a',
      { name: 'a', version: '1.0.0' },
      {
        'index.js': '12345',
        'index.d.ts': '123',
        'lib/more.mjs': '1234567',
        'lib/old.cjs': '12',
      }
    );
    put(
      dir,
      'node_modules/a/node_modules/b',
      { name: 'b', version: '2.0.0' },
      {
        'index.js': '1',
      }
    );
    put(
      dir,
      'node_modules/@s/c',
      { name: '@s/c', version: '3.0.0' },
      {
        'binding.node': '123456789',
        'module.wasm': '12',
      }
    );

    const tree = measureTree(dir);

    expect(tree.packages.map((p) => [p.path, p.name, p.version])).toStrictEqual([
      ['node_modules/@s/c', '@s/c', '3.0.0'],
      ['node_modules/a', 'a', '1.0.0'],
      ['node_modules/a/node_modules/b', 'b', '2.0.0'],
    ]);
    // 3 package.json files, whose sizes are not what this asserts, plus 4 + 1 + 2 files
    expect(tree.files).toBe(3 + 4 + 1 + 2);
    expect(tree.codeBytes).toBe(5 + 7 + 2 + 1);
    expect(tree.nativeBytes).toBe(9 + 2);
    const manifests = ['a', 'b', '@s/c'].reduce(
      (bytes, name) =>
        bytes +
        Buffer.byteLength(
          JSON.stringify({
            name,
            version: name === 'a' ? '1.0.0' : name === 'b' ? '2.0.0' : '3.0.0',
          })
        ),
      0
    );
    expect(tree.unpackedBytes).toBe(manifests + 5 + 3 + 7 + 2 + 1 + 9 + 2);
  });

  it('should count an install script, and a binding.gyp as one', () => {
    const dir = scratch();
    put(dir, 'node_modules/plain', { name: 'plain', version: '1.0.0', scripts: { test: 'x' } });
    put(dir, 'node_modules/post', {
      name: 'post',
      version: '1.0.0',
      scripts: { postinstall: 'node x.js' },
    });
    put(dir, 'node_modules/gyp', { name: 'gyp', version: '1.0.0' }, { 'binding.gyp': '{}' });

    const tree = measureTree(dir);

    expect(tree.installScripts).toBe(2);
    expect(tree.packages.filter((p) => p.installScript).map((p) => p.name)).toStrictEqual([
      'gyp',
      'post',
    ]);
  });

  it('should not count npm bookkeeping or a link as a package of the tree', () => {
    const dir = scratch();
    put(dir, 'node_modules/a', { name: 'a', version: '1.0.0' });
    writeFileSync(join(dir, 'node_modules', '.package-lock.json'), '{}');
    mkdirSync(join(dir, 'node_modules', '.bin'));
    writeFileSync(join(dir, 'node_modules', '.bin', 'a'), '#!/bin/sh');
    let linked = true;
    try {
      symlinkSync(join(dir, 'node_modules', 'a'), join(dir, 'node_modules', 'alias'), 'dir');
    } catch {
      linked = false; // a symlink needs a privilege on Windows that a runner may not have
    }

    const tree = measureTree(dir);

    expect(linked || tree.packages.length === 1).toBe(true);
    expect(tree.packages.map((p) => p.name)).toStrictEqual(['a']);
    expect(tree.files).toBe(1);
  });

  it('should weigh nothing where there is no node_modules', () => {
    expect(measureTree(scratch()).packages).toStrictEqual([]);
  });
});

describe('packedBytes', () => {
  /**
   * @param {string} dir
   * @param {Record<string, { resolved?: string, link?: boolean }>} packages
   */
  function hidden(dir, packages) {
    mkdirSync(join(dir, 'node_modules'), { recursive: true });
    writeFileSync(
      join(dir, 'node_modules', '.package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages })
    );
  }

  it('should add up every tarball, from the registry and from disk', async () => {
    const dir = scratch();
    writeFileSync(join(dir, 'local.tgz'), 'x'.repeat(40));
    hidden(dir, {
      'node_modules/a': { resolved: 'https://registry.example/a.tgz' },
      'node_modules/b': { resolved: 'https://registry.example/b.tgz' },
      'node_modules/local': { resolved: 'file:local.tgz' },
      'node_modules/alias': { link: true },
    });

    const total = await packedBytes(dir, async (url) => (url.endsWith('a.tgz') ? 100 : 1000));

    expect(total).toBe(100 + 1000 + 40);
  });

  it('should not lose a size to the packages being read at the same time', async () => {
    // `total += await size(url)` reads `total` before it waits, so the packages that
    // finish while another waits wrote over each other's: a yargs that is fifteen
    // packages weighed 14,982 bytes, which is one of them
    const dir = scratch();
    const packages = {};
    for (let i = 0; i < 40; i++) {
      packages[`node_modules/p${i}`] = { resolved: `https://registry.example/p${i}.tgz` };
    }
    hidden(dir, packages);

    const total = await packedBytes(dir, async (url) => {
      const n = Number(/p(\d+)\.tgz/.exec(url)?.[1]);
      await new Promise((resolve) => setTimeout(resolve, (n * 7) % 11));
      return 1000 + n;
    });

    expect(total).toBe(40 * 1000 + (39 * 40) / 2);
  });

  it('should ask for each tarball once', async () => {
    const dir = scratch();
    hidden(dir, {
      'node_modules/a': { resolved: 'https://registry.example/same.tgz' },
      'node_modules/x/node_modules/a': { resolved: 'https://registry.example/same.tgz' },
    });
    let asked = 0;

    await packedBytes(dir, async () => {
      asked++;
      return 5;
    });

    expect(asked).toBe(1);
  });

  it('should refuse a package it cannot size rather than count it as nothing', async () => {
    const dir = scratch();
    hidden(dir, { 'node_modules/a': {} });

    await expect(packedBytes(dir, async () => 1)).rejects.toThrow(
      /node_modules\/a has no resolved/
    );
  });
});

describe('sizeByPart', () => {
  it('should split dist by kind and name every other directory', () => {
    const dir = scratch();
    put(
      dir,
      'pkg',
      { name: 'pkg', version: '1.0.0' },
      {
        'dist/a.mjs': '1234',
        'dist/b.mjs': '12',
        'dist/a.d.mts': '123456',
        'docs/x.md': '12345678',
        'README.md': '1',
      }
    );

    expect(
      sizeByPart(join(dir, 'pkg')).map(({ part, files, bytes }) => [part, files, bytes])
    ).toStrictEqual([
      // package.json and the readme: the manifest is 33 bytes and the readme one
      ['(files at the root)', 2, JSON.stringify({ name: 'pkg', version: '1.0.0' }).length + 1],
      ['docs/', 1, 8],
      ['dist/ .mjs files', 2, 6],
      ['dist/ declarations (.d.mts)', 1, 6],
    ]);
  });
});

describe('mismatches', () => {
  it('should name a package that is missing or another version', () => {
    const dir = scratch();
    put(dir, 'node_modules/a', { name: 'a', version: '1.0.0' });
    put(dir, 'node_modules/@s/b', { name: '@s/b', version: '2.0.0' });

    expect(mismatches(dir, { a: '1.0.0', '@s/b': '2.0.0' })).toStrictEqual([]);
    expect(mismatches(dir, { a: '1.0.1', '@s/b': '2.0.0', c: '3.0.0' })).toStrictEqual([
      'a is 1.0.0 where 1.0.1 was asked for',
      'c is not installed',
    ]);
  });
});

describe('installing what this checkout would publish', () => {
  it('should weigh the sigil tarball the way the tarball says it was packed', async () => {
    const dir = scratch();
    const packed = await packPackage(join(repository, 'packages', 'sigil'), join(dir, 'tarballs'));

    const installed = await installStack({
      name: 'sigil',
      source: undefined,
      tarballs: [packed.file],
      scratch: dir,
    });
    const tree = measureTree(installed);

    expect(tree.packages.map((p) => p.name)).toStrictEqual(['@ttylabs/sigil']);
    expect(await packedBytes(installed)).toBe(packed.size);
    // pnpm lists what it packed and the tree is what was unpacked: the two are one
    // set of files, and package.json is among them
    expect(tree.files).toBe(packed.files.length);
    expect(tree.installScripts).toBe(0);
    expect(existsSync(join(installed, 'node_modules', '@ttylabs', 'sigil', 'LICENSE'))).toBe(true);
  }, 120_000);
});

describe.skipIf(process.env.SIGIL_BENCH_OFFLINE)('the footprint suite', () => {
  it('should install every stack, import every entry and write results that are valid', async () => {
    const results = await run({ quick: true });

    expect(results.map((result) => result.scenario)).toStrictEqual([
      ...scenarios.map((scenario) => scenario.name),
      'sigil-subpaths',
    ]);
    const sigil = readJson(join(repository, 'packages', 'sigil', 'package.json'));
    for (const result of results) {
      expect(validateResult(result)).toStrictEqual([]);
      expect(result.kind).toBe('spawn');
      // the floor is in every table
      expect(result.competitors.map((c) => c.name)).toContain("node -e ''");
    }
    // every version is the one the committed manifest pins, read back off the install
    const byName = new Map(
      results.flatMap((result) => result.competitors.map((c) => [c.package, c.version]))
    );
    expect(byName.get('commander')).toBe(declaredVersions('commander').commander);
    expect(byName.get('ink')).toBe(declaredVersions('ink-app').ink);
    expect(byName.get('@ttylabs/sigil')).toBe(sigil.version);
    // the toolchain row weighs the cli, mcp, pty, sigil, node-pty, rolldown, oxc-parser and what they bring
    const toolchain = results.find((result) => result.scenario === 'toolchain');
    expect(toolchain?.competitors[0].footprint?.packages).toBeGreaterThanOrEqual(4);
  }, 600_000);
});
