import {
  addonName,
  assertAddonsFit,
  binaryKind,
  strayAddons,
  type Addon,
} from '../src/build/addons.ts';
import { binaryName, canBuildSea, hostTarget, label, parseTarget } from '../src/build/compile.ts';
import { run } from '../src/index.js';
import { serveRuntimes, stubBun } from './bun-cross.ts';
import { linkedFixture } from './copy-fixture.ts';
import { removeTempDir, tempDir } from './temp.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Native addons in a packaged binary (SIG-1246).
 *
 * Three layers, as `package-command.test.ts` has them. What a header says a file is for, what the
 * bundle holds, and what is refused are all read with nothing installed and always run. The
 * refusals that need a whole `sigil package` run are proved against a bundle made from a fixture
 * whose `.node` file is written here, so no compiler is involved when the answer is "no". And the
 * claim that matters -- a binary made from `examples/xxhash` runs from an empty directory, reuses
 * what it wrote, and does not load a cached file that is not the one it was built with -- is proved
 * with the real example and the real addon, on whichever runtimes this machine can compile with.
 *
 * Nothing here writes to a cache of this machine's. The runtime cache is a directory made for the
 * file, `BUN_INSTALL_CACHE_DIR` and `XDG_CACHE_HOME` are set before anything runs, and a binary is
 * started with every variable that names a home, a cache or a temp directory pointed at a directory
 * of its own -- asserted before it is started.
 */

vi.mock('@ttylabs/sigil/paths', async (original) => {
  const { tempDir } = await import('./temp.js');
  const { join: joinPath } = await import('node:path');
  const box = tempDir('sigil-addon-cache-');
  return {
    ...(await original<typeof import('@ttylabs/sigil/paths')>()),
    cache: (...paths: string[]) => joinPath(box, ...paths),
  };
});

const here = dirname(fileURLToPath(import.meta.url));
const example = resolve(here, '..', '..', '..', 'examples', 'xxhash');
const fixtures = resolve(here, 'fixtures');

const hasBun = Boolean(whichSync('bun'));
const hasBuildSea = canBuildSea();

/** The binary of the example, as this platform spells it. */
const BINARY = binaryName('xxhash', hostTarget());

/** What `hello` hashes to under each algorithm, which the example's own tests pin. */
const HELLO = {
  xxh32: 'fb0077f9',
  xxh64: '26c7827d889f6da3',
  xxh128: 'b5e9c1ad071b3e7fc779cfaa5e523818',
} as const;

/** Runs the CLI with both streams captured. */
async function sigil(...argv: string[]) {
  const chunks: Record<'err' | 'out', string[]> = { err: [], out: [] };
  const spies: { mockRestore: () => void }[] = (['stdout', 'stderr'] as const).map((stream) =>
    vi.spyOn(process[stream], 'write').mockImplementation(((chunk: string | Uint8Array) => {
      chunks[stream === 'stdout' ? 'out' : 'err'].push(chunk.toString());
      return true;
    }) as typeof process.stdout.write)
  );

  for (const level of ['error', 'warn'] as const) {
    spies.push(
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.err.push(args.map(String).join(' '));
      })
    );
  }

  try {
    await run(argv);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }

  return { err: chunks.err.join(''), out: chunks.out.join('') };
}

/** Runs `work` with `dir` first on `PATH`, and puts it back. */
async function withBun<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const path = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${path ?? ''}`;

  try {
    return await work();
  } finally {
    process.env.PATH = path;
    vi.unstubAllGlobals();
  }
}

/** The start of an ELF or PE file for a machine, which is all a header reader looks at. */
function header(kind: 'elf' | 'pe', machine: number): Buffer {
  const bytes = Buffer.alloc(128);

  if (kind === 'elf') {
    bytes.writeUInt32BE(0x7f454c46, 0);
    bytes[4] = 2;
    bytes[5] = 1;
    bytes[7] = 0;
    bytes.writeUInt16LE(machine, 18);
  } else {
    bytes.write('MZ', 0, 'latin1');
    bytes.writeUInt32LE(64, 60);
    bytes.writeUInt32BE(0x50450000, 64);
    bytes.writeUInt16LE(machine, 68);
  }

  return bytes;
}

/** A thin Mach-O header for a cpu type. */
function machO(cpu: number): Buffer {
  const bytes = Buffer.alloc(128);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(cpu, 4);
  return bytes;
}

/** A file that is not for this machine's platform, whichever machine that is. */
function foreign(): Buffer {
  return process.platform === 'win32' ? header('elf', 0x3e) : header('pe', 0x8664);
}

/** An addon as the build records one, for the pure functions. */
function addon(
  file: string,
  bytes: Buffer,
  importers: string[] = [file],
  dependents: string[] = []
): Addon {
  const kind = binaryKind(bytes);

  return {
    arches: kind.arches,
    file,
    hash: createHash('sha256').update(bytes).digest('hex'),
    dependents,
    importers,
    key: 'key',
    name: addonName(file),
    platform: kind.platform,
    size: bytes.byteLength,
  };
}

describe('what a .node file is for', () => {
  it('should read the platform and architecture from an ELF header', () => {
    expect(binaryKind(header('elf', 0x3e))).toEqual({ arches: ['x64'], platform: 'linux' });
    expect(binaryKind(header('elf', 0xb7))).toEqual({ arches: ['arm64'], platform: 'linux' });
  });

  it('should not call an ELF file for another system Linux', () => {
    const freebsd = header('elf', 0x3e);
    freebsd[7] = 9;

    expect(binaryKind(freebsd).platform).toBeUndefined();
  });

  it('should read a thin Mach-O file', () => {
    expect(binaryKind(machO(0x0100000c))).toEqual({ arches: ['arm64'], platform: 'darwin' });
    expect(binaryKind(machO(0x01000007))).toEqual({ arches: ['x64'], platform: 'darwin' });
  });

  it('should read both halves of a universal Mach-O file', () => {
    const bytes = Buffer.alloc(128);
    bytes.writeUInt32BE(0xcafebabe, 0);
    bytes.writeUInt32BE(2, 4);
    bytes.writeUInt32BE(0x01000007, 8);
    bytes.writeUInt32BE(0x0100000c, 28);

    expect(binaryKind(bytes)).toEqual({ arches: ['x64', 'arm64'], platform: 'darwin' });
  });

  it('should read a PE file', () => {
    expect(binaryKind(header('pe', 0x8664))).toEqual({ arches: ['x64'], platform: 'windows' });
    expect(binaryKind(header('pe', 0xaa64))).toEqual({ arches: ['arm64'], platform: 'windows' });
  });

  it('should say nothing about a file it cannot read, and never throw', () => {
    const unknown = { arches: [], platform: undefined };

    expect(binaryKind(Buffer.alloc(0))).toEqual(unknown);
    expect(
      binaryKind(Buffer.from('not a binary at all, and longer than the shortest header'))
    ).toEqual(unknown);
    // a PE whose header offset points past the end of the file
    const lost = header('pe', 0x8664);
    lost.writeUInt32LE(0xffffff, 60);
    expect(binaryKind(lost)).toEqual(unknown);
  });

  it('should reduce a file name to what no file system reads as more than a name', () => {
    expect(addonName('/x/y/xxhash.darwin-arm64.node')).toBe('xxhash.darwin-arm64');
    expect(addonName('/x/y/we ird\u0007.node')).toBe('we_ird_');
    expect(addonName('/x/y/.hidden.node')).toBe('hidden');
  });
});

describe('which addons fit a target', () => {
  const linux = parseTarget('linux-x64');
  const windows = parseTarget('windows-x64');

  it('should accept the addon that is for the target', () => {
    const one = addon('/a/x.linux-x64.node', header('elf', 0x3e));

    expect(() => assertAddonsFit([one], [linux])).not.toThrow();
  });

  it('should refuse a target no addon is for, naming the package and what the bundle holds', () => {
    const root = tempDir('sigil-addon-fit-');
    mkdirSync(join(root, 'loader'));
    writeFileSync(join(root, 'loader', 'package.json'), '{"name":"loader-pkg"}');
    const file = join(root, 'loader', 'x.linux-x64.node');

    expect(() =>
      assertAddonsFit(
        [addon(file, header('elf', 0x3e), [join(root, 'loader', 'index.js')])],
        [windows]
      )
    ).toThrow(
      /Cannot package for windows-x64: the native addon loader-pkg loads is for another platform.*x\.linux-x64\.node \(linux-x64\).*not downloaded/s
    );
  });

  it("should ask each loader on its own, so another package's addon is no answer", () => {
    const one = addon('/a/one.linux-x64.node', header('elf', 0x3e), ['/a/one.js']);
    const two = addon('/b/two.win32-x64.node', header('pe', 0x8664), ['/b/two.js']);

    expect(() => assertAddonsFit([one, two], [linux])).toThrow(/for another platform/);
    expect(() => assertAddonsFit([one, two], [windows])).toThrow(/for another platform/);
  });

  it('should accept a loader that has the addon for each target among several', () => {
    const importers = ['/a/index.js'];
    const both = [
      addon('/a/x.linux-x64.node', header('elf', 0x3e), importers),
      addon('/a/x.win32-x64.node', header('pe', 0x8664), importers),
    ];

    expect(() => assertAddonsFit(both, [linux, windows])).not.toThrow();
  });

  it('should not count an addon whose header says nothing against a target', () => {
    const unknown = addon('/a/mystery.node', Buffer.from('x'.repeat(100)));

    expect(() => assertAddonsFit([unknown], [linux, windows])).not.toThrow();
  });
});

describe('a target that none of the addons a package loads is for', () => {
  const windows = parseTarget('windows-x64');
  const linux = parseTarget('linux-x64');

  /**
   * A loader in a package of its own, an addon beside it, and a package that depends on it with
   * the manifest `dependent` says -- the shape `chokidar` has over `fsevents`.
   */
  function reached(dependent: Record<string, unknown>, bytes: Buffer = header('elf', 0x3e)) {
    const dir = tempDir('sigil-addon-reached-');
    const loader = join(dir, 'node_modules', 'loader');
    const outer = join(dir, 'node_modules', 'outer');
    mkdirSync(loader, { recursive: true });
    mkdirSync(outer, { recursive: true });
    writeFileSync(join(loader, 'package.json'), '{"name":"loader"}');
    writeFileSync(join(loader, 'index.js'), "module.exports = require('./x.node')");
    writeFileSync(join(loader, 'x.node'), bytes);
    writeFileSync(join(outer, 'package.json'), JSON.stringify({ name: 'outer', ...dependent }));
    writeFileSync(join(outer, 'index.js'), "module.exports = require('loader')");
    return addon(
      join(loader, 'x.node'),
      bytes,
      [join(loader, 'index.js')],
      [join(outer, 'index.js')]
    );
  }

  it('should only be warned about when the package is an optional dependency of what imports it', () => {
    const one = reached({ optionalDependencies: { loader: '1.0.0' } });

    const warnings = assertAddonsFit([one], [windows, linux]);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /loader is an optional dependency.*another platform than windows-x64.*x\.node \(linux-x64\)/s
    );
  });

  it('should be refused when the package is a dependency like any other', () => {
    const one = reached({ dependencies: { loader: '1.0.0' } });

    expect(() => assertAddonsFit([one], [windows])).toThrow(/Cannot package for windows-x64/);
  });

  it('should be refused when the package is optional for one importer and not another', () => {
    const one = reached({ optionalDependencies: { loader: '1.0.0' } });
    const other = tempDir('sigil-addon-other-');
    writeFileSync(join(other, 'package.json'), '{"name":"other","dependencies":{"loader":"1"}}');
    writeFileSync(join(other, 'index.js'), '');

    expect(() =>
      assertAddonsFit(
        [{ ...one, dependents: [...one.dependents, join(other, 'index.js')] }],
        [windows]
      )
    ).toThrow(/Cannot package for windows-x64/);
  });

  it('should be refused when the package is one of several optional dependencies, as a platform package is', () => {
    const one = reached({
      optionalDependencies: { loader: '1.0.0', 'loader-linux': '1.0.0', 'loader-win32': '1.0.0' },
    });

    expect(() => assertAddonsFit([one], [windows])).toThrow(/Cannot package for windows-x64/);
  });

  it('should be refused when nothing says what depends on it', () => {
    const one = reached({ optionalDependencies: { loader: '1.0.0' } });

    expect(() => assertAddonsFit([{ ...one, dependents: [] }], [windows])).toThrow(
      /Cannot package for windows-x64/
    );
  });

  it('should be refused when the importer has no manifest that reads', () => {
    const one = reached({});
    const missing = join(tempDir('sigil-addon-nomanifest-'), 'index.js');

    expect(() => assertAddonsFit([{ ...one, dependents: [missing] }], [windows])).toThrow(
      /Cannot package for windows-x64/
    );
  });
});

describe('an addon the bundle cannot see being loaded', () => {
  it("should not let an addon carried in a nested package hide the outer one's own", () => {
    const root = tempDir('sigil-addon-nested-');
    const outer = join(root, 'outer');
    const inner = join(outer, 'node_modules', 'inner');
    mkdirSync(join(outer, 'build'), { recursive: true });
    mkdirSync(inner, { recursive: true });
    writeFileSync(join(outer, 'package.json'), '{"name":"outer"}');
    writeFileSync(join(outer, 'build', 'outer.node'), 'outer');
    writeFileSync(join(inner, 'package.json'), '{"name":"inner"}');
    writeFileSync(join(inner, 'native.node'), 'inner');

    const carried = addon(join(inner, 'native.node'), Buffer.from('inner'));

    expect(strayAddons([outer, inner], [carried]).map((one) => one.file)).toEqual([
      join(outer, 'build', 'outer.node'),
    ]);
  });

  it('should find a .node file in an inlined package that nothing carries', () => {
    const root = tempDir('sigil-addon-stray-');
    const pkg = join(root, 'pkg');
    mkdirSync(join(pkg, 'prebuilds', 'x'), { recursive: true });
    mkdirSync(join(pkg, 'node_modules', 'inner'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), '{"name":"strayer"}');
    writeFileSync(join(pkg, 'prebuilds', 'x', 'b.node'), 'b');
    writeFileSync(join(pkg, 'prebuilds', 'a.node'), 'a');
    writeFileSync(join(pkg, 'node_modules', 'inner', 'c.node'), 'c');

    const found = strayAddons([pkg], []);

    expect(found.map((one) => one.file)).toEqual([
      join(pkg, 'prebuilds', 'a.node'),
      join(pkg, 'prebuilds', 'x', 'b.node'),
    ]);
    expect(found[0]).toMatchObject({ directory: pkg, name: 'strayer' });
  });

  it('should leave out the files of a package that has an addon carried', () => {
    // node-gyp's second copy, another platform's build and a fixture are all the same case: the
    // package loads by a literal path, so it is not a loader the bundle failed to follow
    const root = tempDir('sigil-addon-carried-');
    mkdirSync(join(root, 'build', 'Release', 'obj.target'), { recursive: true });
    writeFileSync(join(root, 'package.json'), '{"name":"carrier"}');
    writeFileSync(join(root, 'build', 'Release', 'held.node'), 'held');
    writeFileSync(join(root, 'build', 'Release', 'obj.target', 'held.node'), 'held');
    writeFileSync(join(root, 'lost.node'), 'lost');

    const held = addon(join(root, 'build', 'Release', 'held.node'), Buffer.from('held'));

    expect(strayAddons([root], [held])).toEqual([]);
  });

  it('should leave out a file whose bytes are an addon the bundle carries, in another package', () => {
    const one = tempDir('sigil-addon-same-one-');
    const two = tempDir('sigil-addon-same-two-');
    writeFileSync(join(one, 'held.node'), 'held');
    writeFileSync(join(two, 'copy.node'), 'held');
    writeFileSync(join(two, 'other.node'), 'other');

    const found = strayAddons([two], [addon(join(one, 'held.node'), Buffer.from('held'))]);

    expect(found.map((one) => one.file)).toEqual([join(two, 'other.node')]);
  });

  it('should read a directory that is not there as holding nothing', () => {
    expect(strayAddons([join(tempDir('sigil-addon-gone-'), 'nowhere')], [])).toEqual([]);
  });
});

/**
 * Packages an app made here whose addon is not for this machine, or that hides one from the
 * bundle, and reads what was refused. Nothing is compiled: the refusal comes first.
 */
describe.skipIf(!hasBuildSea && process.platform === 'win32')('sigil package and an addon', () => {
  /** An app that imports `loader`, a copy of the buildable fixture with `loader` in its node_modules. */
  function app(
    files: Record<string, string | Buffer>,
    /** The manifest of the app's own package, and of `watcher` when there is one. */
    options: { watcher?: boolean } = {}
  ): string {
    const root = linkedFixture(join(fixtures, 'buildable'), 'sigil-addon-app-');
    const dir = join(root, 'node_modules', 'loader');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      '{"name":"loader","version":"1.0.0","main":"index.js"}'
    );

    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), content);
    }

    if (options.watcher) {
      // `chokidar` over `fsevents`: the package that loads it lists it as optional, and loads it in a try
      const watcher = join(root, 'node_modules', 'watcher');
      mkdirSync(watcher, { recursive: true });
      writeFileSync(
        join(watcher, 'package.json'),
        '{"name":"watcher","version":"1.0.0","main":"index.js","optionalDependencies":{"loader":"1.0.0"}}'
      );
      writeFileSync(
        join(watcher, 'index.js'),
        "let loader = null;\ntry { loader = require('loader'); } catch {}\nmodule.exports = loader;"
      );
    }

    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        dependencies: {
          '@ttylabs/sigil': '*',
          ...(options.watcher ? { watcher: '1.0.0' } : { loader: '1.0.0' }),
        },
        name: 'buildable',
        type: 'module',
      })
    );
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import loader from '${options.watcher ? 'watcher' : 'loader'}';
export default {
  baseDir: import.meta.dirname,
  commands: './commands',
  desc: 'uses ' + String(loader),
  name: 'buildable',
};
`
    );

    return root;
  }

  /** Packages `root` for this machine with whichever runtime can be had without fetching one. */
  async function pack(root: string, ...extra: string[]) {
    const out = tempDir('sigil-addon-out-');
    const argv = ['package', root, '--out', out, ...extra];

    if (hasBuildSea) {
      return { ...(await sigil(...argv, '--runtime', 'node')), dir: out };
    }

    return { ...(await withBun(stubBun(), () => sigil(...argv, '--runtime', 'bun'))), dir: out };
  }

  let exitCode: typeof process.exitCode;

  beforeAll(() => {
    exitCode = process.exitCode;
  });

  afterEach(() => {
    process.exitCode = exitCode;
  });

  /** A loader that names an addon for more than one platform, as a napi-rs one does. */
  const PICKS = `let addon = null;
try { addon = require('./native.win32-x64.node'); } catch {}
try { addon = require('./native.linux-x64.node'); } catch {}
module.exports = addon;`;

  it('should refuse an addon for another platform than the target, naming it', async () => {
    const root = app({ 'index.js': PICKS, 'native.win32-x64.node': foreign() });

    const { err } = await pack(root);

    expect(err).toMatch(
      /Cannot package for \S+: the native addon loader loads is for another platform/
    );
    expect(err).toContain('native.win32-x64.node');
    expect(process.exitCode).toBeTruthy();
  }, 60_000);

  it('should warn, and not refuse, an addon for another platform in a package its importer lists as optional', async () => {
    // `fsevents` under chokidar: one addon, one platform, optional everywhere else, with no build
    // of it for the target to install
    const root = app(
      {
        'index.js':
          "try { module.exports = require('./fsevents.node'); } catch { module.exports = null; }",
        'fsevents.node': foreign(),
      },
      { watcher: true }
    );

    const { dir, err } = await pack(root);

    expect(err.replace(/\s+/g, ' ')).toContain(
      'loader is an optional dependency and its native addon is for another platform than'
    );
    expect(err).toContain('fsevents.node');
    expect(err.replace(/\s+/g, ' ')).toContain('must cope with its absence');
    expect(err).not.toMatch(/Cannot package/);
    expect(process.exitCode).toBeFalsy();
    expect(readdirSync(dir)).toHaveLength(1);
  }, 120_000);

  it('should refuse a loader that reaches one addon with one unguarded require, as `keytar` does', async () => {
    // no `try`, no fallback and no `optionalDependencies`: on the target the first require
    // dies, so a binary that is written is a binary that cannot start
    const root = app({
      'index.js': "module.exports = require('./native.node');",
      'native.node': foreign(),
    });
    const out = tempDir('sigil-addon-keytar-');

    const { err } = hasBuildSea
      ? await sigil('package', root, '--out', out, '--runtime', 'node')
      : await withBun(stubBun(), () => sigil('package', root, '--out', out, '--runtime', 'bun'));

    expect(err).toMatch(
      /Cannot package for \S+: the native addon loader loads is for another platform/
    );
    expect(err).toContain('native.node');
    expect(process.exitCode).toBeTruthy();
    expect(readdirSync(out)).toEqual([]);
  }, 60_000);

  /**
   * `ws` over `bufferutil`: the first loads the second in a `try`, the second loads its prebuild by
   * a path it works out in another and falls back to JavaScript. It packaged and ran before an
   * addon was carried, and has to still.
   */
  function wsLikeApp(): string {
    const root = app({
      'index.js':
        "let b; try { b = require('bufferutil'); } catch { b = 'MISSING'; } module.exports = b;",
    });
    const dir = join(root, 'node_modules', 'bufferutil');
    const prebuilds = join(dir, 'prebuilds', `${process.platform}-${process.arch}`);
    mkdirSync(prebuilds, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      '{"name":"bufferutil","version":"1.0.0","main":"index.js"}'
    );
    writeFileSync(
      join(dir, 'index.js'),
      "try { module.exports = require(require('node:path').join(__dirname, 'prebuilds', process.platform + '-' + process.arch, 'bufferutil.node')); } catch { module.exports = require('./fallback'); }"
    );
    writeFileSync(join(dir, 'fallback.js'), "module.exports = 'FALLBACK';");
    writeFileSync(join(prebuilds, 'bufferutil.node'), header('elf', 0x3e));

    return root;
  }

  it('should warn about an addon the bundle does not reach, and package a package that has a fallback', async () => {
    const { dir, err } = await pack(wsLikeApp());

    expect(err).toContain('bufferutil holds a native addon file the bundle does not reach');
    expect(err).toContain('bufferutil.node');
    expect(err.replace(/\s+/g, ' ')).toContain('The binary does not carry it');
    expect(err).not.toMatch(/Cannot package|^Error:/m);
    expect(process.exitCode).toBeFalsy();

    // the claim is that it runs, on the fallback: a stub `bun` writes a placeholder
    if (hasBuildSea) {
      const ran = spawnSync(join(dir, binaryName('buildable', hostTarget())), ['--help'], {
        encoding: 'utf-8',
      });

      expect(ran.status, ran.stderr).toBe(0);
      expect(ran.stdout).toContain('FALLBACK');
    }
  }, 120_000);

  it.skipIf(!hasBun)(
    'should run a package with a fallback, over an addon the bundle does not reach, on bun',
    async () => {
      const out = tempDir('sigil-addon-out-');
      const { err } = await sigil('package', wsLikeApp(), '--out', out, '--runtime', 'bun');

      expect(err).toContain('bufferutil holds a native addon file the bundle does not reach');
      expect(process.exitCode).toBeFalsy();

      const ran = spawnSync(join(out, binaryName('buildable', hostTarget())), ['--help'], {
        encoding: 'utf-8',
      });

      expect(ran.status, ran.stderr).toBe(0);
      expect(ran.stdout).toContain('FALLBACK');
    },
    120_000
  );

  it('should write no binary when it refuses', async () => {
    const root = app({ 'index.js': PICKS, 'native.win32-x64.node': foreign() });
    const out = tempDir('sigil-addon-none-');

    await (hasBuildSea
      ? sigil('package', root, '--out', out, '--runtime', 'node')
      : withBun(stubBun(), () => sigil('package', root, '--out', out, '--runtime', 'bun')));

    expect(readdirSync(out)).toEqual([]);
  }, 60_000);

  /** An app with a `src/addons/` directory of its own and no native addon anywhere. */
  function appWithAddonsDirectory(): string {
    const root = app({ 'index.js': 'module.exports = 1;' });
    mkdirSync(join(root, 'src', 'addons'));
    writeFileSync(join(root, 'src', 'addons', 'extra.ts'), "export const extra = 'EXTRA';\n");
    writeFileSync(
      join(root, 'src', 'index.ts'),
      `import loader from 'loader';
import { extra } from './addons/extra.ts';
export default {
  baseDir: import.meta.dirname,
  desc: extra + String(loader),
  name: 'buildable',
  run() {},
};
`
    );

    return root;
  }

  // `./addons/` is a path an app can write, and an import of it was left unresolved on both
  // runtimes with no native addon anywhere: a binary that died at start, or a compile that refused.
  // Packaged is not the claim -- the Node binary was written and died at its first line -- so each
  // is run, and only a real compile can be
  it.skipIf(!hasBuildSea)(
    "should not take an addons directory of the app for the addon plugin's own, on node",
    async () => {
      const out = tempDir('sigil-addon-out-');
      const { err } = await sigil(
        'package',
        appWithAddonsDirectory(),
        '--out',
        out,
        '--runtime',
        'node'
      );

      expect(err).not.toMatch(/Cannot|Could not resolve|^Error:/m);
      expect(process.exitCode).toBeFalsy();

      const ran = spawnSync(join(out, binaryName('buildable', hostTarget())), ['--help'], {
        encoding: 'utf-8',
      });

      expect(ran.status, ran.stderr).toBe(0);
      expect(ran.stdout).toContain('EXTRA');
    },
    120_000
  );

  it.skipIf(!hasBun)(
    "should not take an addons directory of the app for the addon plugin's own, on bun",
    async () => {
      const out = tempDir('sigil-addon-out-');
      const { err } = await sigil(
        'package',
        appWithAddonsDirectory(),
        '--out',
        out,
        '--runtime',
        'bun'
      );

      expect(err).not.toMatch(/Cannot|Could not resolve|^Error:/m);
      expect(process.exitCode).toBeFalsy();

      const ran = spawnSync(join(out, binaryName('buildable', hostTarget())), ['--help'], {
        encoding: 'utf-8',
      });

      expect(ran.status, ran.stderr).toBe(0);
      expect(ran.stdout).toContain('EXTRA');
    },
    120_000
  );

  it('should keep refusing an import nothing resolves in an app that carries an addon', async () => {
    // the gate that finds a missing package is not turned off for what an addon's loader tries:
    // a require() inside a try is not reported, and one outside it still is
    const root = app({
      'index.js':
        "try { module.exports = require('./native.node'); } catch { module.exports = null; }\nmodule.exports.missing = require('not-installed-anywhere');",
      'native.node': foreign(),
    });

    const { err } = await pack(root);

    expect(err).toContain('not-installed-anywhere');
    expect(process.exitCode).toBeTruthy();
  }, 60_000);
});

/** The addon packages a hello hash needs, to compare a binary's answers with. */
function hello(binary: string, env: NodeJS.ProcessEnv, cwd: string, algorithm = 'xxh64') {
  return spawnSync(binary, ['-a', algorithm, '-'], {
    cwd,
    encoding: 'utf-8',
    env,
    input: 'hello',
    timeout: 60_000,
  });
}

/**
 * Every place a binary or the runtime inside it could write a cache, set to a directory of this
 * test's own -- and asserted to be one before anything is started.
 */
function isolated(root: string): { cache: string; env: NodeJS.ProcessEnv; tmp: string } {
  const cache = join(root, 'cache');
  const tmp = join(root, 'tmp');
  const home = join(root, 'home');

  for (const dir of [cache, tmp, home]) {
    mkdirSync(dir, { recursive: true });
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    TEMP: tmp,
    TMP: tmp,
    TMPDIR: tmp,
    USERPROFILE: home,
    XDG_CACHE_HOME: cache,
  };

  for (const name of [
    'HOME',
    'LOCALAPPDATA',
    'TEMP',
    'TMP',
    'TMPDIR',
    'USERPROFILE',
    'XDG_CACHE_HOME',
  ]) {
    expect(String(env[name]).startsWith(root), `${name} must be under the test's directory`).toBe(
      true
    );
  }

  return { cache, env, tmp };
}

/** The files in the addon directory, which is the one place a binary writes. */
function cached(cache: string): string[] {
  const dir = join(cache, 'sigil', 'addons');
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * `examples/xxhash` packaged and run: the claim the ticket is about, with the real addon.
 *
 * Each runtime packages once and every test starts from an empty cache of its own, so the order of
 * the tests does not matter and a binary never meets a file another test made.
 */
describe.each([
  { has: hasBuildSea, runtime: 'node' },
  { has: hasBun, runtime: 'bun' },
] as const)('a binary of examples/xxhash on $runtime', ({ has, runtime }) => {
  const root = tempDir(`sigil-addon-${runtime}-`);
  const out = join(root, 'out');
  const binary = join(out, BINARY);
  let box = 0;

  /** A fresh home, cache, temp directory and working directory. */
  function fresh() {
    const dir = join(root, `run-${box++}`);
    mkdirSync(dir, { recursive: true });
    const home = isolated(dir);
    const cwd = join(dir, 'empty');
    mkdirSync(cwd);
    return { ...home, cwd };
  }

  beforeAll(async () => {
    const dir = join(root, 'build');
    mkdirSync(dir);
    // a build is a thing that writes to the caches of whatever it is told, and Bun's own install
    // cache is one of them
    const built = isolated(dir);
    vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(built.cache, 'bun-install'));
    vi.stubEnv('XDG_CACHE_HOME', built.cache);
    vi.stubEnv('TMPDIR', built.tmp);
    expect(process.env.BUN_INSTALL_CACHE_DIR?.startsWith(root)).toBe(true);

    const { err } = await sigil('package', example, '--out', out, '--runtime', runtime);

    expect(err).not.toMatch(/^Error:/m);
    expect(existsSync(binary), err).toBe(true);
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await removeTempDir(root);
  }, 60_000);

  it.skipIf(!has)(
    'should hash from an empty directory, with the addon written to the user cache',
    () => {
      const { cache, cwd, env, tmp } = fresh();

      for (const [algorithm, expected] of Object.entries(HELLO)) {
        const result = hello(binary, env, cwd, algorithm);

        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toBe(`${expected}  -\n`);
      }

      const files = cached(cache);
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^xxhash\..+-[0-9a-f]{16}\.node$/);

      // and nowhere else: not the temp directory, and not beside the binary
      expect(readdirSync(tmp)).toEqual([]);
      expect(readdirSync(out)).toEqual([BINARY]);
      expect(readdirSync(cwd)).toEqual([]);

      if (process.platform !== 'win32') {
        expect(statSync(join(cache, 'sigil', 'addons', files[0] as string)).mode & 0o777).toBe(
          0o700
        );
      }
    },
    120_000
  );

  it.skipIf(!has)(
    'should reuse the cached addon on the second run',
    () => {
      const { cache, cwd, env } = fresh();

      expect(hello(binary, env, cwd).status).toBe(0);
      const [name] = cached(cache) as [string];
      const file = join(cache, 'sigil', 'addons', name);
      const before = statSync(file, { bigint: true });

      const again = hello(binary, env, cwd);

      expect(again.stdout).toBe(`${HELLO.xxh64}  -\n`);
      expect(cached(cache)).toEqual([name]);

      const after = statSync(file, { bigint: true });
      expect(after.ino).toBe(before.ino);
      expect(after.mtimeNs).toBe(before.mtimeNs);
    },
    120_000
  );

  it.skipIf(!has)(
    'should rewrite a truncated cached file rather than load it',
    () => {
      const { cache, cwd, env } = fresh();

      expect(hello(binary, env, cwd).status).toBe(0);
      const [name] = cached(cache) as [string];
      const file = join(cache, 'sigil', 'addons', name);
      const whole = sha(file);
      const size = statSync(file).size;

      truncateSync(file, Math.floor(size / 2));

      const again = hello(binary, env, cwd);

      expect(again.status, again.stderr).toBe(0);
      expect(again.stdout).toBe(`${HELLO.xxh64}  -\n`);
      expect(statSync(file).size).toBe(size);
      expect(sha(file)).toBe(whole);
    },
    120_000
  );

  it.skipIf(!has)(
    'should rewrite a cached file of the right size that is not the addon',
    () => {
      const { cache, cwd, env } = fresh();

      expect(hello(binary, env, cwd).status).toBe(0);
      const [name] = cached(cache) as [string];
      const file = join(cache, 'sigil', 'addons', name);
      const whole = sha(file);
      const size = statSync(file).size;

      // the size is the one thing a check that only looked at the size would agree with
      const fd = openSync(file, 'r+');
      writeSync(fd, Buffer.from('this is not the addon'), 0, 21, Math.floor(size / 2));
      closeSync(fd);
      expect(statSync(file).size).toBe(size);
      expect(sha(file)).not.toBe(whole);

      const again = hello(binary, env, cwd);

      expect(again.status, again.stderr).toBe(0);
      expect(again.stdout).toBe(`${HELLO.xxh64}  -\n`);
      expect(sha(file)).toBe(whole);
    },
    120_000
  );

  it.skipIf(!has)(
    'should write one file when several start at once on an empty cache',
    async () => {
      const { cache, cwd, env } = fresh();

      const codes = await Promise.all(
        Array.from(
          { length: 6 },
          () =>
            new Promise<{ code: number | null; out: string }>((done) => {
              const child = spawn(binary, ['-a', 'xxh64', '-'], { cwd, env });
              let out = '';
              child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
              child.on('close', (code) => done({ code, out }));
              child.stdin.end('hello');
            })
        )
      );

      expect(codes.map((one) => one.code)).toEqual(Array(6).fill(0));
      expect(codes.map((one) => one.out)).toEqual(Array(6).fill(`${HELLO.xxh64}  -\n`));

      // one addon and no half-written file left beside it
      expect(cached(cache)).toHaveLength(1);
      expect(cached(cache)[0]).toMatch(/\.node$/);
    },
    120_000
  );
});

/**
 * A target that is not this machine's, packaged with the real addon, is refused: the bundle holds
 * this machine's addon and nothing else, and it is not downloaded.
 */
describe.skipIf(!hasBun || process.platform === 'win32')(
  'examples/xxhash for another target',
  () => {
    it('should refuse a target the installed addon is not for, naming the addon', async () => {
      const other = ['linux-x64', 'linux-arm64', 'windows-x64']
        .map(parseTarget)
        .find((target) => label(target) !== label(hostTarget()));
      const out = tempDir('sigil-addon-cross-');
      const cache = tempDir('sigil-addon-cross-cache-');
      vi.stubEnv('BUN_INSTALL_CACHE_DIR', join(cache, 'bun-install'));
      vi.stubEnv('XDG_CACHE_HOME', cache);
      serveRuntimes();
      const bun = stubBun();

      try {
        const { err } = await withBun(bun, () =>
          sigil('package', example, '--out', out, '--runtime', 'bun', '--target', label(other!))
        );

        expect(err).toContain(`Cannot package for ${label(other!)}`);
        expect(err).toContain('@node-rs/xxhash');
        expect(err).toContain('xxhash.');
        expect(readdirSync(out)).toEqual([]);
      } finally {
        vi.unstubAllEnvs();
        process.exitCode = undefined;
      }
    }, 120_000);
  }
);
